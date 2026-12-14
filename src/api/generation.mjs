// 负责单次任务运行、事件持久化、结算与版本提交。调度顺序由队列决定。
import { failure } from '../../errors.mjs'
import { engineer, streamModel, sourceApp } from '../../engine.mjs'
import { MAX_REPAIRS, verifier, encode, REVIEW_STATUS, MODEL_LABEL } from '../../agents.mjs'
export function createGenerator({
  store: { db, get, run, active },
  provider: { hy, apiKey, model, price, url },
  check,
  fits,
  snapshot,
  modelDay,
  callLimit,
}) {
  const queue = () => new Promise((resolve) => setImmediate(resolve))
  async function generate(
    owner,
    pid,
    { q, plan, base, candidate, input, resume, prefix, saved },
    controller,
    emit = () => {},
  ) {
    const key = q.key,
      log = [
        {
          text: q.prompt,
          target: q.target,
          title: resume?.title,
          check: resume?.smoke,
          role: 'user',
          model: q.model,
          max: q.max,
          low: q.low,
          high: q.high,
        },
      ]
    let progress = saved || { raw: '', files: {}, rev: q.rev }
    const checkpoint = (raw, files) => {
      progress = { raw, files: files || progress.files, rev: q.rev }
    }
    const cancelled = () => controller.signal.throwIfAborted()
    function event(role, text, extra = {}) {
      cancelled()
      if (extra.check || extra.smoke) log[0].check = extra.check ?? extra.smoke
      if (extra.generatedTitle) log[0].generatedTitle = extra.generatedTitle
      // 一次只写一个文件。切换文件或收到流结束回执时，在同一次落库中更新前一行。
      const previous = log.at(-1)
      if (previous?.writing && previous.phase === 'coding') {
        previous.phase = 'written'
        previous.text = '已写入 ' + previous.writing
        if (extra.phase === 'written' && extra.writing === previous.writing) {
          run('UPDATE runs SET log=? WHERE id=?', JSON.stringify(log), key)
          emit({ role, text, ...extra })
          return
        }
      }
      // 流式规划共用一条时间线记录，避免每个字段新增一个步骤。
      const card = extra.phase === 'planning' && log.find((x) => x.phase === 'planning')
      if (card) Object.assign(card, { role, text, ...extra })
      else log.push({ role, text, at: Date.now(), ...extra })
      run('UPDATE runs SET log=? WHERE id=?', JSON.stringify(log), key)
      emit({ role, text, ...extra })
      console.log(JSON.stringify({ ts: Date.now(), trace: key.slice(0, 12), role, step: log.length }))
    }
    try {
      // 任务已通过受理检查并落库。只记录本轮实际准备的上下文，不重放服务启动步骤。
      event('初始化', '已核对项目归属和需求安全范围')
      if (resume) event('初始化', '已校验待修复的源码快照和项目版本')
      else if (prefix) event('初始化', '已校验断点版本并加载续写上下文')
      else if (q.seed) event('初始化', '已加载模板快照')
      else if (base) event('初始化', '已加载项目源码 · 版本 ' + q.rev)
      else event('初始化', '项目已就绪，已整理本轮需求')
      if (q.target) event('初始化', '已载入本轮圈选范围和修改要求')
      if (q.max) event('初始化', '已登记本轮模型用量预留')
      if (resume?.restoredBlank) event('初始化', '检测到旧补丁清空文件，已取回该批修改前的完整工程')
      if (resume?.restoredEntry) event('初始化', '已恢复本轮首次入口失败前的源码，重新检查依赖与编译')
      if (prefix) event('执行', '从已保存的代码断点继续')
      else if (resume) event('修复', '已恢复失败源码 · 重新验证，最多 ' + MAX_REPAIRS + ' 次模型修复')
      else event('规划', plan.goal)
      await queue()
      if (!candidate && hy) {
        let cost = 0,
          tokens = 0
        const settle = () => {
          db.exec('BEGIN IMMEDIATE')
          try {
            run('UPDATE model_calls SET tokens=? WHERE id=?', tokens, key)
            run('UPDATE runs SET price=?,settled=1 WHERE id=?', cost, key)
            db.exec('COMMIT')
          } catch (err) {
            db.exec('ROLLBACK')
            throw err
          }
        }
        let pending = false
        const call = async (messages, round, delta) => {
          cancelled()
          if (round) {
            if (round >= q.rounds) throw Error('当前工程仅预留一次调用，修复未执行')
            const info = get('SELECT network FROM model_calls WHERE id=?', key)
            // 修复可能跨越北京时间零点，按实际调用日核算。
            const day = modelDay()
            const reason = callLimit(day)
            if (reason) throw Error(reason + '，修复已暂停')
            run('INSERT INTO attempts VALUES(?,?,?,?)', owner, info.network, day, Date.now())
          }
          event(
            round ? '修复' : prefix ? '执行' : '规划',
            round
              ? MODEL_LABEL + ' · 第 ' + round + '/' + MAX_REPAIRS + ' 次修复'
              : prefix
                ? MODEL_LABEL + ' · 续写代码'
                : MODEL_LABEL + ' · 正在制定实现方案',
            !round && !prefix ? { phase: 'planning' } : {},
          )
          pending = true
          const u = await streamModel({
            model,
            apiKey,
            url,
            signal: controller.signal,
            messages,
            delta,
            maxTokens: round ? 2500 : 14500,
          })
          cost += price(u.prompt_tokens, u.completion_tokens)
          tokens += u.prompt_tokens + u.completion_tokens

          pending = false
          if (u.truncated) throw Error('输出超长，请分步创建')
          event(round ? '修复' : '执行', '已用 ' + tokens + ' Tokens')
        }
        try {
          candidate = await engineer({
            input,
            base,
            resume,
            prefix,
            checkpoint,
            call,
            event,
            emit,
            signal: controller.signal,
          })
        } finally {
          if (!pending && (tokens || resume)) settle()
        }
      }
      if (!candidate) {
        event('执行', '正在请求 ' + q.model)
        const response = await fetch(url.replace(/\/$/, '') + '/chat/completions', {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]),
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
          body: JSON.stringify({
            model,
            max_tokens: 1200,
            messages: input,
            ...(hy ? { thinking: { type: 'disabled' } } : {}),
          }),
        })
        check(response.ok, '模型请求失败 ' + response.status)
        const j = await response.json(),
          u = j.usage
        check(
          [u?.prompt_tokens, u?.completion_tokens].every((x) => Number.isSafeInteger(x) && x >= 0),
          '用量待对账',
        )
        const amount = price(u.prompt_tokens, u.completion_tokens)
        db.exec('BEGIN IMMEDIATE')
        try {
          if (hy)
            run('UPDATE model_calls SET tokens=? WHERE id=?', u.prompt_tokens + u.completion_tokens, key)
          run('UPDATE runs SET price=?,settled=1 WHERE id=?', amount, key)
          db.exec('COMMIT')
        } catch (err) {
          db.exec('ROLLBACK')
          throw err
        }
        if (hy) event('执行', 'DeepSeek已返回 · ' + (u.prompt_tokens + u.completion_tokens) + ' Tokens')
        check(amount <= q.max, '费用异常，已停止')
        const raw = j.choices?.[0]?.message?.content || ''
        try {
          candidate = JSON.parse(raw)
        } catch {
          event('修复', '清理模型返回的代码围栏，重新验证')
          candidate = JSON.parse(
            raw.replace(/^.*?\x60\x60\x60(?:json)?/s, '').replace(/\x60\x60\x60\s*$/, ''),
          )
        }
        check(!candidate.unsupported, '当前组件无法满足该需求')
      }
      check(fits(encode(candidate)), '工程超出容量')
      if (!sourceApp(candidate)) {
        verifier(candidate, base, plan.scope)
        for (const [file, obj] of Object.entries(candidate)) {
          const code = encode(obj),
            before = base && !q.seed ? encode(base[file]) : ''
          if (before !== code) event('执行', file + '.json', { file, code, before })
          await queue()
        }
        event('验证', '检查组件契约、选区与版本')
        verifier(JSON.parse(encode(candidate)), base, plan.scope)
      } else {
        if (q.seed && !q.max)
          for (const [file, code] of Object.entries(candidate.files))
            event('执行', file, { file, code, before: '' })
        event(
          '验证',
          candidate.interactionPending
            ? '已构建，可预览和发布。请手动确认上述交互。'
            : '源码构建与浏览器检查通过',
        )
      }
      cancelled()
      db.exec('BEGIN IMMEDIATE')
      try {
        check(
          run(
            'UPDATE projects SET rev=rev+1,source=?,updated=? WHERE id=? AND rev=? AND draft IS NULL',
            encode(candidate),
            Date.now(),
            pid,
            q.rev,
          ).changes,
          '版本冲突，已保留当前版本',
        )
        const kind = q.seed && !q.max ? '模板克隆' : '智能体生成'
        snapshot(pid, kind + (candidate.interactionPending ? ' · 交互待确认' : ''))
        run(
          'UPDATE runs SET status=? WHERE id=?',
          candidate.interactionPending ? REVIEW_STATUS : '验证通过',
          key,
        )
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    } catch (err) {
      const message = controller.signal.aborted
        ? '已停止'
        : /^[\u4e00-\u9fa5]/.test(err.message)
          ? err.message
          : '生成中断，请检查模型或组件配置'
      if (message === '已停止') {
        for (const e of log) if (e.file) progress.files[e.file] = e.code
        log[0].checkpoint = progress
      }
      if (message !== '已停止')
        console.warn(
          JSON.stringify({
            ts: Date.now(),
            trace: key.slice(0, 12),
            code: failure(message).code,
            op: 'generate',
          }),
        )
      run('UPDATE runs SET status=?,log=? WHERE id=?', message, JSON.stringify(log), key)
    } finally {
      active.delete(pid)
    }
  }
  db.exec('CREATE TABLE IF NOT EXISTS attempts(owner TEXT,network TEXT,day TEXT,ts INTEGER)')
  if (!get('SELECT 1 FROM attempts'))
    run('INSERT INTO attempts SELECT owner,network,day,ts FROM model_calls JOIN runs USING(id)')
  db.exec(
    'CREATE TABLE IF NOT EXISTS suggestion_usage(tokens INTEGER); INSERT INTO suggestion_usage SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM suggestion_usage)',
  )
  return generate
}

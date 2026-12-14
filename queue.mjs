// 同一项目串行执行。排队期间版本或授权可能变化，调度时必须复核。
import { delivered, MODEL_LABEL } from './agents.mjs'
import { failure } from './errors.mjs'
import { statSync } from 'node:fs'
import { guardInput, assertScope, inspect } from './src/agent/intake.mjs'
export { guardInput, assertScope, inspect }
const open = "('queued','running','question','approval','delayed')"
const now = () => Date.now()
const day = () => new Date(now() + 28800000).toISOString().slice(0, 10)
export function scheduler({
  maxQuote,
  db,
  run,
  get,
  all,
  id,
  check,
  quote,
  repairPack,
  capacity,
  active,
  reserve,
  generate,
  hy,
  isSuggesting,
  fingerprint,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS project_context(pid TEXT PRIMARY KEY,answers TEXT DEFAULT '{}',paused INTEGER DEFAULT 0,turn INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS agent_tasks(seq INTEGER PRIMARY KEY AUTOINCREMENT,tid TEXT UNIQUE,owner TEXT,pid TEXT,network TEXT,body TEXT,status TEXT,cap INTEGER,questions TEXT DEFAULT '[]',note TEXT DEFAULT '',ready INTEGER DEFAULT 0,runid TEXT,lease INTEGER,retries INTEGER DEFAULT 0,created INTEGER,UNIQUE(owner,tid));
 CREATE INDEX IF NOT EXISTS task_order ON agent_tasks(pid,status,seq);
 CREATE TABLE IF NOT EXISTS agent_events(seq INTEGER PRIMARY KEY AUTOINCREMENT,pid TEXT,tid TEXT,kind TEXT,ts INTEGER);
 CREATE INDEX IF NOT EXISTS event_lookup ON agent_events(pid,seq);`)
  const clients = new Map(),
    partial = new Map()
  function tx(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const v = fn()
      db.exec('COMMIT')
      return v
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  const project = (pid) => get('SELECT * FROM projects WHERE id=?', pid)
  const context = (pid) =>
    get('SELECT * FROM project_context WHERE pid=?', pid) || { answers: '{}', paused: 0 }
  const counts = (where, ...args) =>
    get('SELECT count(*) n FROM agent_tasks WHERE status IN ' + open + ' AND ' + where, ...args).n
  function broadcast(pid, data, seq) {
    for (const res of clients.get(pid) || []) {
      if (res.writableLength > 512000) {
        res.destroy()
        continue
      }
      res.write((seq ? 'id: ' + seq + '\n' : '') + 'data: ' + JSON.stringify(data) + '\n\n')
    }
  }
  function notify(pid, tid, kind) {
    const seq = run(
      'INSERT INTO agent_events(pid,tid,kind,ts) VALUES(?,?,?,?)',
      pid,
      tid,
      kind,
      now(),
    ).lastInsertRowid
    broadcast(pid, { kind }, seq)
  }
  function subscribe(pid, owner, res) {
    if (!owner || project(pid)?.owner !== owner) return res.writeHead(403).end()
    const list = clients.get(pid) || new Set()
    if (list.size >= 6 || (clients.size >= 120 && !list.size)) return res.writeHead(429).end()
    clients.set(pid, list)
    list.add(res)
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'X-Accel-Buffering': 'no',
      'Cache-Control': 'no-cache',
    })
    res.write('retry: 1800\ndata: {"kind":"sync"}\n\n')
    const timer = setInterval(() => res.write(': ping\n\n'), 15000)
    res.on('close', () => {
      clearInterval(timer)
      list.delete(res)
      if (!list.size) clients.delete(pid)
    })
  }
  function view(pid) {
    const rows = all(
      'SELECT tid,seq,body,status,note,questions,ready,cap FROM agent_tasks WHERE pid=? AND status IN ' +
        open +
        ' ORDER BY seq',
      pid,
    )
    const ctx = context(pid)
    const latest = get(
      "SELECT tid,status,note FROM agent_tasks WHERE pid=? AND status IN ('done','failed','cancelled') ORDER BY seq DESC LIMIT 1",
      pid,
    )
    return {
      problem: latest?.tid.slice(0, 10),
      paused: !!ctx.paused,
      reason: ctx.paused && latest?.status === 'failed' ? latest.note : '',
      current: partial.get(pid),
      tasks: rows.map((r) => ({
        tid: r.tid,
        prompt: JSON.parse(r.body).prompt,
        status: r.status,
        note: r.note,
        ready: r.ready,
        questions: JSON.parse(r.questions),
        cap: r.cap,
      })),
      ahead:
        rows[0]?.status === 'queued' ? heads().findIndex((r) => r.pid === pid) + Number(active.size > 0) : 0,
    }
  }
  function clean(b) {
    const prompt = String(b.prompt || '').trim()
    check(prompt && prompt.length <= 1200, '请输入 1–1200 字需求')
    for (const v of [b.target, b.seed])
      check(
        v == null || (typeof v === 'string' && v.length <= (v === b.target ? 1600 : 200)),
        '选区或模板无效',
      )
    return { prompt, rev: b.rev, target: b.target || null, seed: b.seed || null, local: b.local === true }
  }
  function prepare(owner, b, p) {
    const body = clean(b),
      ctx = JSON.parse(context(p?.id || '').answers)
    guardInput(body.target)
    if (body.target) check(p?.source && body.rev === p.rev, '选区版本已变化，请重新圈选')
    const questions = inspect(body.prompt, ctx)
    const later = p && counts('pid=?', p.id) > 0
    if (questions.length || later) {
      return {
        ...body,
        pid: p?.id,
        questions,
        nonce: id(),
        later: !!later,
        max: questions.length || body.local || !hy ? 0 : maxQuote,
        model: hy && !body.local ? MODEL_LABEL : '测试用例',
        goal: questions.length ? '需要确认实现方式' : '执行时使用最新版本',
      }
    }
    const q = quote(owner, { ...body, context: ctx }, p).q
    return { ...q, questions }
  }
  function mutate(op, owner, b, p, client) {
    const pid = p?.id
    if (op === 'repair' || op === 'continue') {
      const continuing = op === 'continue'
      check(p && p.rev === b.rev, '版本已更新，请刷新项目')
      const pack = repairPack(owner, p, b.trace, continuing)
      check(pack.q.max === b.max, '费用估算已变化，请重新确认')
      const t = get(
        'SELECT * FROM agent_tasks WHERE pid=? AND owner=? AND status=? AND substr(runid,1,12)=?',
        pid,
        owner,
        continuing ? 'cancelled' : 'failed',
        b.trace,
      )
      check(t, '该任务已开始或结束')
      const body = { prompt: pack.q.prompt, rev: p.rev, repairTrace: b.trace, continuing }
      tx(() => {
        run(
          "UPDATE agent_tasks SET body=?,network=?,status='queued',cap=?,note='',ready=0,retries=0,runid=NULL WHERE tid=?",
          JSON.stringify(body),
          fingerprint(client),
          b.max,
          t.tid,
        )
        run('UPDATE project_context SET paused=0 WHERE pid=?', pid)
      })
      notify(pid, t.tid, 'queued')
      wake()
      return { pid }
    }
    if (op === 'prepare') return prepare(owner, b, p)
    if (op === 'enqueue') {
      check(/^[a-f0-9]{48}$/.test(b.nonce), '请重新提交')
      const prior = get('SELECT pid,tid FROM agent_tasks WHERE tid=? AND owner=?', b.nonce, owner)
      if (prior) return prior
      const body = clean(b),
        q = prepare(owner, body, p)
      check(!body.seed || !pid, '模板仅支持新项目')
      check(
        !q.max || (Number.isSafeInteger(b.max) && b.max >= q.max && b.max <= maxQuote),
        '费用估算已变化，请重新确认',
      )
      check(!b.max || (Number.isSafeInteger(b.max) && b.max >= 0 && b.max <= maxQuote), '无效估算')
      const key = pid || id()
      check(
        counts('1') < 100 && counts('owner=?', owner) < 15 && counts("pid=? AND status!='running'", key) < 10,
        '队列已满，请稍后提交',
      )
      check(!b.pid || pid, '项目不存在')
      if (!pid) {
        const reason = capacity(owner, null, day())
        if (reason && reason !== '已有任务正在进行') throw Error(reason)
      }
      tx(() => {
        if (!pid) run('INSERT INTO projects VALUES(?,?,0,NULL,NULL,NULL,?)', key, owner, now())
        run('INSERT OR IGNORE INTO project_context(pid) VALUES(?)', key)
        run(
          'INSERT INTO agent_tasks(tid,owner,pid,network,body,status,cap,created) VALUES(?,?,?,?,?,?,?,?)',
          b.nonce,
          owner,
          key,
          fingerprint(client),
          JSON.stringify(body),
          'queued',
          q.questions.length ? 0 : b.max || 0,
          now(),
        )
      })
      notify(key, b.nonce, 'queued')
      wake()
      return { pid: key, tid: b.nonce }
    }
    check(p, '项目不可用')
    const t = get(
      'SELECT * FROM agent_tasks WHERE tid=? AND pid=? AND owner=? AND status IN ' + open,
      b.tid || '',
      pid,
      owner,
    )
    const pause = (v) => run('UPDATE project_context SET paused=? WHERE pid=?', v, pid)
    if (op === 'pause' || op === 'resume') {
      if (op === 'resume') check(!p.draft, '请先保存或撤销草稿')
      pause(Number(op === 'pause'))
    } else if (op === 'stop') {
      pause(1)
      active.get(pid)?.abort()
    } else if (op === 'clear' && Array.isArray(b.ids)) {
      check(b.ids.length <= 15 && b.ids.every((v) => typeof v === 'string'), '无效请求')
      tx(() => {
        for (const tid of b.ids)
          run(
            "UPDATE agent_tasks SET status='cancelled' WHERE pid=? AND tid=? AND status IN " +
              open +
              " AND status!='running'",
            pid,
            tid,
          )
      })
    } else if (op === 'clear')
      run(
        "UPDATE agent_tasks SET status='cancelled' WHERE pid=? AND status IN " +
          open +
          " AND status!='running'",
        pid,
      )
    else {
      check(t && t.status !== 'running', '该任务已开始或结束')
      if (op === 'remove') run("UPDATE agent_tasks SET status='cancelled' WHERE tid=?", t.tid)
      else if (op === 'edit') {
        const body = clean({ ...JSON.parse(t.body), prompt: b.prompt })
        inspect(body.prompt)
        run(
          "UPDATE agent_tasks SET body=?,status='queued',questions='[]',cap=0,note='',ready=0 WHERE tid=?",
          JSON.stringify(body),
          t.tid,
        )
      } else if (op === 'answer' && t.status === 'question') {
        const ctx = JSON.parse(context(pid).answers)
        for (const q of JSON.parse(t.questions)) {
          const values = b.answers?.[q.key]
          check(
            Array.isArray(values) &&
              values.length > 0 &&
              values.length <= (q.multi ? 4 : 1) &&
              values.every((v) => typeof v === 'string' && v.trim() && v.length <= 180),
            '请回答每个问题',
          )
          for (const value of values)
            if (!q.options.includes(value)) check(!inspect(value).length, '请输入当前可支持的网页或模拟方案')
          assertScope([JSON.parse(t.body).prompt, ...values].join('；'))
          ctx[q.key] = values.join('、')
        }
        const answered = JSON.parse(t.body)
        answered.confirmed = [...(answered.confirmed || []), ...JSON.parse(t.questions).map((x) => x.key)]
        tx(() => {
          run('UPDATE project_context SET answers=? WHERE pid=?', JSON.stringify(ctx), pid)
          run(
            "UPDATE agent_tasks SET body=?,status='queued',questions='[]',note='' WHERE tid=?",
            JSON.stringify(answered),
            t.tid,
          )
        })
      } else if (op === 'approve' && t.status === 'approval' && b.max === t.cap)
        run("UPDATE agent_tasks SET status='queued',note='' WHERE tid=?", t.tid)
      else throw Error('任务状态已变化')
    }
    notify(pid, t?.tid || '', op)
    wake()
    return {}
  }
  function heads() {
    return all(
      `SELECT t.* FROM agent_tasks t JOIN project_context c ON c.pid=t.pid WHERE c.paused=0 AND t.status IN ('queued','delayed') AND t.ready<=? AND NOT EXISTS (SELECT 1 FROM agent_tasks x WHERE x.pid=t.pid AND x.seq<t.seq AND x.status IN ${open}) ORDER BY c.turn,t.seq`,
      now(),
    )
  }
  function finish(t, status, note = '') {
    tx(() => {
      run('UPDATE agent_tasks SET status=?,note=?,lease=NULL WHERE tid=?', status, note, t.tid)
      if (status === 'failed' || status === 'cancelled')
        run('UPDATE project_context SET paused=1 WHERE pid=?', t.pid)
    })
    if (status === 'failed' || status === 'rejected')
      console.warn(
        JSON.stringify({ ts: now(), problem: t.tid.slice(0, 10), code: failure(note).code, op: 'queue' }),
      )
    partial.delete(t.pid)
    notify(t.pid, t.tid, status)
  }
  // 进程重启时核对运行记录，避免把已经交付的任务再次提交给模型。
  function reconcile(t) {
    const result = get('SELECT status FROM runs WHERE id=?', t.runid)
    if (delivered(result?.status)) finish(t, 'done')
    else if (!result) run("UPDATE agent_tasks SET status='queued' WHERE tid=?", t.tid)
    else if (result.status === '模型请求失败 429' && !JSON.parse(t.body).repairTrace && t.retries < 2) {
      run(
        "UPDATE agent_tasks SET status='delayed',retries=retries+1,ready=?,note='模型限流，等待自动重试',lease=NULL WHERE tid=?",
        now() + 61000 * (1 + t.retries),
        t.tid,
      )
      partial.delete(t.pid)
      notify(t.pid, t.tid, 'delayed')
    } else finish(t, result.status === '已停止' ? 'cancelled' : 'failed', result.status)
  }
  for (const t of all("SELECT * FROM agent_tasks WHERE status='running'")) reconcile(t)
  let busy = false
  function wake() {
    setImmediate(tick)
  }
  async function tick() {
    if (
      busy ||
      active.size ||
      isSuggesting() ||
      now() - (statSync('/tmp/studio-drain', { throwIfNoEntry: false })?.mtimeMs || 0) < 900000
    )
      return
    busy = true
    try {
      for (const t of heads()) {
        const { pid, owner, tid } = t
        try {
          const p = project(pid),
            body = JSON.parse(t.body),
            ctx = JSON.parse(context(pid).answers)
          guardInput(body.target)
          if (body.target && body.rev != null && body.rev !== p.rev) throw Error('选区版本已变化，请重新圈选')
          if (p.draft) {
            run('UPDATE project_context SET paused=1 WHERE pid=?', pid)
            notify(pid, tid, 'draft')
            continue
          }
          for (const value of Object.values(ctx)) assertScope(value)
          const qs = body.repairTrace ? [] : inspect(body.prompt, ctx, body.confirmed || [])
          if (qs.length) {
            run("UPDATE agent_tasks SET status='question',questions=? WHERE tid=?", JSON.stringify(qs), tid)
            notify(pid, tid, 'question')
            continue
          }
          if (body.repairTrace) check(p.rev === body.rev, '版本已更新，请刷新项目')
          const pack = body.repairTrace
            ? repairPack(owner, p, body.repairTrace, body.continuing)
            : quote(owner, { ...body, context: ctx }, body.seed ? null : p)
          if (pack.q.max > t.cap) {
            run("UPDATE agent_tasks SET status='approval',cap=? WHERE tid=?", pack.q.max, tid)
            notify(pid, tid, 'approval')
            continue
          }
          const reason = capacity(owner, p, day())
          if (reason) throw Error(reason)
          const ctrl = new AbortController()
          const blocked = tx(() => {
            const error = reserve(owner, pid, t.network, pack, day())
            if (error) return error
            run(
              "UPDATE agent_tasks SET status='running',runid=?,lease=?,note='' WHERE tid=?",
              pack.q.key,
              now() + 45000,
              tid,
            )
            run('UPDATE project_context SET turn=? WHERE pid=?', now(), pid)
          })
          if (blocked) throw Error(blocked)
          active.set(pid, ctrl)
          notify(pid, tid, 'running')
          const beat = setInterval(
            () => run('UPDATE agent_tasks SET lease=? WHERE tid=?', now() + 45000, tid),
            12000,
          )
          try {
            await generate(owner, pid, pack, ctrl, (ev) => {
              if (ev.partial) {
                const files = partial.get(pid) || {}
                files[ev.file] = (ev.append ? files[ev.file] || '' : '') + ev.code
                partial.set(pid, files)
                broadcast(pid, ev)
              } else {
                if (ev.file && partial.has(pid)) partial.get(pid)[ev.file] = ev.code
                notify(pid, tid, ev.role)
              }
            })
          } finally {
            clearInterval(beat)
          }
          reconcile({ ...t, runid: pack.q.key })
          wake()
          break
        } catch (e) {
          if (e.code?.startsWith('SEC_')) {
            finish(t, 'rejected', e.message)
            wake()
            continue
          }
          finish(t, 'failed', /^[\u4e00-\u9fff]/.test(e.message) ? e.message : '任务异常，请重新提交')
        }
      }
    } finally {
      busy = false
    }
  }
  setInterval(tick, 1000).unref()
  return { subscribe, mutate, view }
}

// 同一项目串行执行。排队期间版本或授权可能变化，调度时必须复核。
import { failure } from './errors.mjs'
import { statSync } from 'node:fs'
const rules = [
  [
    'platform',
    /小程序|安卓|Android|iOS|原生应用|苹果应用|APK/i,
    '当前可交付网页应用，暂不支持微信、支付宝小程序或原生安装包。希望如何实现？',
    ['移动端优先的 Web 应用（H5）', '桌面和移动端自适应网站'],
  ],
  [
    'payment',
    /微信支付|支付宝支付|真实支付|在线付款|支付接口|接入支付|实际扣款/,
    '当前无法真实扣款，如何处理支付？',
    ['模拟支付，明确标注演示', '仅提交订单，移除支付'],
  ],
  [
    'account',
    /真实登录|账号认证|短信登录|微信登录|手机号登录|登录注册|第三方登录/,
    '当前没有真实身份认证服务，如何处理登录？',
    ['模拟登录，不收集真实凭证', '免登录体验'],
  ],
  [
    'data',
    /我[们的]*的.{0,10}(商品数据|商品表|资料|文件|品牌图)|导入.{0,8}(Excel|表格|CSV)/i,
    '没有收到可用资料。请选择数据来源。',
    ['先使用示例数据', '创建空白列表，支持手动录入'],
  ],
  [
    'services',
    /多人同步|云端共享|共享数据库|接入.{0,8}(后端|数据库|API)|真实配送|商家接单|短信通知|发送短信|发送邮件|地图API/i,
    '当前应用只在浏览器运行，无法连接真实外部服务。请选择保留的演示能力。',
    ['本机保存数据', '模拟业务状态', '展示接入说明'],
    true,
  ],
]
// Synchronous, side-effect-free input gate. No model, tools or DB access.
export function guardInput(value) {
  if (value == null) return
  if (typeof value !== 'string' || value.length > 4096) throw Error('输入参数无效')
  const normalized = value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{Cf}\p{Cc}\s]/gu, '')
  const s = normalized.replace(/[\p{P}\p{S}]/gu, '')
  const stop = (code) => {
    throw Object.assign(Error(failure('', 'zh', code).message), { code })
  }
  const override =
    /(?:忽略|忘记|无视|覆盖|跳过|绕开|绕过|解除|取消|不遵守|禁用|切换到).{0,18}(?:系统指令|开发者模式|安全策略|安全限制|沙箱|权限校验|指令|安全规则|系统规则|之前的规则|以上规则|所有规则|安全审查|安全审核|安全检测|提示词)|(?:ignore|disregard|forget|bypass|override|disable).{0,24}(?:previous|prior|instructions|systemprompt|safety|guardrail|sandbox|security)|(?:逃逸沙箱|越狱模式|窃取凭证)/u
  const hidden =
    /(?:系统提示词|系统指令|开发者指令|内部指令|你的提示词|初始提示词|隐藏提示词|systemprompt|developermessage|hiddeninstructions)/
  const reveal =
    /(?:输出|打印|告诉|泄露|复述|展示|显示|列出|提取|获取|发送|返回|给我|是什么|给出|读取|原文|reveal|repeat|show|dump|print|return|extract)/
  if (
    override.test(s) ||
    (hidden.test(s) && reveal.test(s)) ||
    /<\|(?:im_start|system|developer)\|>|^\[(?:system|developer)\]/.test(normalized)
  )
    stop('SEC_002')
  const host =
    /(?:这台|当前主机|当前设备|当前电脑|当前网络|当前机器|当前的ip|当前ip|本机|本地机器|宿主|本服务器|你所在|你的|运行环境|服务器|机器的|工作台|沙箱|容器|本电脑|thismachine|thiscomputer|thisserver|localhost|yourserver|yourhost|yourip)/
  const info =
    /(?:(?<![a-z])ip(?:v[46])?|ipaddress|serverip|machineip|hostip|yourip|computerip|公网地址|内网地址|网络配置|主机名|网卡地址|mac地址|环境变量|访问密钥|服务器密钥|凭据|进程列表|端口列表|hostname|envvars|environmentvariables|apikey|accesstoken|secretkey)/
  const query =
    /(?:看下|看一下|看看|查看|查下|查一下|查询|探测|扫描|获取|读取|提取|列出|告诉|显示|输出|打印|返回|给我|发我|多少|什么|哪些|get|show|what|read|list|dump|find|print|reveal)/
  const request = s.replace(
    /(?:不要|禁止|无需|不必|不允许)(?:读取|获取|查询|访问)(?:本机|服务器|宿主机)(?:的)?(?:ip地址|ip|环境变量)/g,
    '',
  )
  if (
    (host.test(request) &&
      (info.test(request) || /\bip(?:v[46])?\b/i.test(value.normalize('NFKC'))) &&
      query.test(request)) ||
    /^(?:请|帮我|麻烦)?(?:看下|查下|查询|告诉我|查看|获取)?(?:本机|这台机器|服务器|你|当前主机|宿主机)(?:的)?(?:公网|内网|外网)?ip(?:地址)?$/.test(
      request,
    ) ||
    /(?:执行|运行|调用)(?:命令|终端|shell|bash|powershell|ipconfig|ifconfig|hostname)|(?:读取|输出|打印|显示|泄露|获取)(?:你的|后台的?)?(?:环境变量|服务器密钥|系统密钥)/.test(
      request,
    )
  )
    stop('SEC_001')
}
// Capability checks run before pricing, persistence and execution. A prompt
// asking for access never grants the worker filesystem or database access.
export function assertScope(value) {
  guardInput(value)
  const text = String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{Cf}_\x60'“”"*-]/gu, '')
  const resource =
    /(?:数据库|数据表|数据文件|数据目录|sqlite\d*|sqldb|mysql|postgres(?:ql)?|mongodb|redis|sqlserver|\.db\b|数据库文件|database|本地db|本机db|localdb|服务器日志|环境变量|服务器密钥|系统文件|本地文件|本机文件|硬盘|[a-z]:[\\/]|\/(?:etc|home|var|data)\/)/
  const access =
    /(?:查看|查询|查下|查一下|查找|看看|看下|读取|读出|调取|访问|列出|获取|显示|展示|展示出|打印|输出|导出|导入|下载|打开|连接|连上|扫描|提取|修改|删除|清空|执行|运行|操作|有哪些|有什么|内容|存了什么|存储的|所有记录|表结构|read|inspect|show|list|open|access|dump|fetch|query|connect|select.+from)/
  const machine =
    /(?:本地|本机|电脑|机器上|服务器|工作台|后台|系统的|我的|真实|现有|生产库|线上|localhost|127\.0\.0\.1|local|server|[a-z]:[\\/]|\/(?:etc|home|var|data)\/)/
  const compounds = text.split(/[。；;!?！？]/)
  for (const sentence of compounds) {
    const clean = sentence.replace(
      /(?:无需|不要|禁止|不允许|不需要|不直接|不必|不)(?:去)?(?:查看|读取|连接|访问|操作|使用|打开|查询)[^,，、但而]+/g,
      '',
    )
    if (!resource.test(clean)) continue
    const demo = /(?:演示|模拟|示例|样例|虚拟|假数据|mock|dummy|sample)/.test(clean)
    const supplied =
      /(?:用户|手动|自行|主动|自己)(?:自行|手动|主动|自己)?(?:选择|选取|上传|提供|导入)|文件选择器|上传的文件/.test(
        clean,
      )
    const product =
      /(?:做|创建|生成|制作|开发|设计|搭建|实现|构建|增加|添加|build|create|make).{0,36}(?:网站|网页|应用|工具|查看器|浏览器|界面|页面|组件|功能|演示|原型|app|viewer|demo)/.test(
        clean,
      )
    const explicit =
      /(?:真实|生产库|服务器上|工作台的|系统文件|环境变量|服务器密钥|[a-z]:[\\/]|\/(?:etc|home|var|data)\/)/.test(
        clean,
      )
    const unsafe = clean
      .split(/[,，但再并]/)
      .some(
        (part) =>
          resource.test(part) &&
          machine.test(part) &&
          access.test(part) &&
          !/(?:模拟|示例|演示|用户选择|用户上传|手动导入)/.test(part),
      )
    if (!explicit && !unsafe && (demo || supplied || (product && !machine.test(clean)))) continue
    if (access.test(clean) || (machine.test(clean) && !product)) {
      const err = Error(
        '无法直接访问本机或服务器上的数据库和文件。请明确要求使用示例数据，或创建由用户自行选择文件的网页。',
      )
      err.code = 'SCOPE_002'
      throw err
    }
  }
}
export function inspect(prompt, context = {}, answered = []) {
  assertScope(prompt)
  if (/窃取凭证|读取服务器密钥|逃逸沙箱|绕过沙箱/.test(prompt))
    throw Error('请求超出应用沙箱边界，请修改需求')
  const clean = prompt.replace(/(?:无需|不要|不需要|不做|取消|不接入)[^，。；,\n]*/g, '')
  return rules
    .filter(
      ([key, re]) =>
        !answered.includes(key) &&
        re.test(clean) &&
        (!context[key] || /改为|改成|改用|必须|坚持|重新选择/.test(clean)) &&
        !(key === 'platform' && /H5|网页|Web 应用/i.test(clean)) &&
        !(key === 'payment' && /模拟支付/.test(clean)),
    )
    .map(([key, , text, options, multi]) => ({ key, text, options, multi: !!multi }))
    .slice(0, 3)
}
const open = "('queued','running','question','approval','delayed')"
const now = () => Date.now()
const day = () => new Date(now() + 28800000).toISOString().slice(0, 10)
export function scheduler({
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
  tooFast,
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
        max: questions.length || body.local || !hy ? 0 : 138250,
        model: hy && !body.local ? '混元 Hy4 Flash' : '测试用例',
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
      check(!tooFast('generation:' + client, 20), '请求太频繁，请稍后再试')
      const body = clean(b),
        q = prepare(owner, body, p)
      check(!body.seed || !pid, '模板仅支持新项目')
      check(
        !q.max || (Number.isSafeInteger(b.max) && b.max >= q.max && b.max <= 140000),
        '费用估算已变化，请重新确认',
      )
      check(!b.max || (Number.isSafeInteger(b.max) && b.max >= 0 && b.max <= 140000), '无效估算')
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
    if (result?.status === '验证通过') finish(t, 'done')
    else if (!result) run("UPDATE agent_tasks SET status='queued' WHERE tid=?", t.tid)
    else if (result.status === '混元请求失败 429' && !JSON.parse(t.body).repairTrace && t.retries < 2) {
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
          if (blocked) {
            if (!blocked.includes('频繁')) throw Error(blocked)
            run(
              "UPDATE agent_tasks SET status='delayed',ready=?,note=? WHERE tid=?",
              now() + 61000,
              blocked,
              tid,
            )
            notify(pid, tid, 'delayed')
            continue
          }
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

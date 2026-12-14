// 演示版由单进程协调队列与 SQLite 写入。项目访问、预算和版本检查均以服务端为准。
import { prepareTemplateSnapshot } from './template-snapshot.mjs'
import { quotaReader } from './quota.mjs'
import { failure } from './errors.mjs'
import { scheduler, guardInput, assertScope } from './queue.mjs'
import { validateFiles } from './check.mjs'
import { sourceApp } from './src/agent/planning.mjs'
import { createVersions, shortTitle } from './src/api/versions.mjs'
import { createProbes } from './src/api/regions.mjs'
import { createRequests } from './src/api/requests.mjs'
import { createGenerator } from './src/api/generation.mjs'
import { createSuggestions } from './src/api/suggestions.mjs'
import { shell, policy } from './frame-html.mjs'
import { gzipSync } from 'node:zlib'
import http from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, createHmac } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { isIPv4 } from 'node:net'
import { MAX_REPAIRS, verifier, encode, delivered, REVIEW_STATUS } from './agents.mjs'
const e = process.env,
  port = Number(e.PORT || 3000),
  publicPort = Number(e.PUBLIC_PORT || 4000),
  ip = e.PUBLIC_IP ?? '127.0.0.1'
if (!isIPv4(ip) || ip === '0.0.0.0' || port === publicPort) throw Error('请配置 PUBLIC_IP 和两个不同的端口')
const fixture = e.STUDIO_TEST_FIXTURE === '1' && e.BIND === '127.0.0.1' && ip === '127.0.0.1'
const origin = 'http://' + ip + ':' + port,
  site = 'http://' + ip + ':' + publicPort
const db = new DatabaseSync(e.DB || 'studio.db')
db.exec(
  'PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,owner TEXT,rev INTEGER,source TEXT,draft TEXT,published TEXT,updated INTEGER);CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,pid TEXT,owner TEXT,day TEXT,price INTEGER,settled INTEGER,log TEXT,status TEXT);',
)
db.exec(
  'CREATE TABLE IF NOT EXISTS library(id TEXT PRIMARY KEY,owner TEXT,title TEXT,prompt TEXT,source TEXT)',
)
const get = (s, ...p) => db.prepare(s).get(...p),
  run = (s, ...p) => db.prepare(s).run(...p),
  all = (s, ...p) => db.prepare(s).all(...p)
// 老版本按私有约定保存，只有用户明确发布的新快照才允许跨会话读取。
if (!all('PRAGMA table_info(library)').some((column) => column.name === 'shared'))
  db.exec('ALTER TABLE library ADD COLUMN shared INTEGER NOT NULL DEFAULT 0')
const visibleTemplate = (tid, owner) =>
  get('SELECT source,prompt FROM library WHERE id=? AND (owner=? OR shared=1)', tid, owner)
run("UPDATE runs SET status='中断，请重试' WHERE status='进行中'")
const id = () => randomBytes(24).toString('hex'),
  secret = id(),
  sign = (x) => createHmac('sha256', secret).update(JSON.stringify(x)).digest('hex')
const hy =
  e.MODEL_ENABLED === 'yes' &&
  /^ep-[a-z0-9-]+$/.test(e.OPENAI_MODEL) &&
  e.OPENAI_BASE_URL === 'https://tokenhub.tencentmaas.com/v1'
if (e.MODEL_ENABLED === 'yes' && e.OPENAI_BASE_URL?.includes('tencentmaas.com') && !hy)
  throw Error('无效TokenHub 接入点')
const apiKey = hy ? readFileSync('/run/secrets/hy', 'utf8').trim() : e.OPENAI_API_KEY
if (
  hy &&
  (e.OPENAI_BASE_URL !== 'https://tokenhub.tencentmaas.com/v1' ||
    !apiKey ||
    +e.INPUT_PRICE !== 1 ||
    +e.OUTPUT_PRICE !== 4)
)
  throw Error('TokenHub 配置无效')
db.exec(
  'CREATE TABLE IF NOT EXISTS model_calls(id TEXT PRIMARY KEY,network TEXT,ts INTEGER,tokens INTEGER);CREATE TABLE IF NOT EXISTS app_salt(s TEXT PRIMARY KEY)',
)
if (!get('SELECT s FROM app_salt')) run('INSERT INTO app_salt VALUES(?)', id())
const salt = get('SELECT s FROM app_salt').s
const fingerprint = (ip) => createHmac('sha256', salt).update(ip).digest('hex')
const model = e.OPENAI_MODEL,
  pi = +e.INPUT_PRICE,
  po = +e.OUTPUT_PRICE,
  daily = Math.floor(+e.DAILY_CNY * 1e6)
const ready =
  e.MODEL_ENABLED === 'yes' &&
  model &&
  e.OPENAI_BASE_URL &&
  apiKey &&
  (hy ? [pi, po] : [pi, po, daily]).every((x) => Number.isFinite(x) && x > 0)
const price = (i, o) => Math.ceil(i * pi + o * po)
const repairBudget = MAX_REPAIRS * price(50000, 2500)
function check(ok, msg) {
  if (!ok) throw Error(msg)
}
const active = new Map()
const maxSource = 192 * 1024
// 模型读取各条消息的正文，HTTP 封装产生的第二次 JSON 转义不计入上下文。
const maxInputBytes = 192 * 1024
const inputSize = (messages) => messages.reduce((total, m) => total + Buffer.byteLength(m.content), 1024)
const bytes = (x) => Buffer.byteLength(x, 'utf8')
const fits = (x) => bytes(x) <= maxSource
const windows = new Map()
function tooFast(ip, limit) {
  const now = Date.now()
  let row = windows.get(ip)
  if (!row || row.end <= now) {
    if (windows.size >= 5000) {
      for (const [key, v] of windows) if (v.end <= now) windows.delete(key)
      if (windows.size >= 5000) return true
    }
    row = { end: now + 60000, count: 0 }
    windows.set(ip, row)
  }
  return ++row.count > limit
}
const pageSize = get('PRAGMA page_size').page_size
const usedBytes = () =>
  pageSize * (get('PRAGMA page_count').page_count - get('PRAGMA freelist_count').freelist_count)
db.exec(
  'CREATE INDEX IF NOT EXISTS runs_pid ON runs(pid);CREATE INDEX IF NOT EXISTS runs_day ON runs(day);CREATE INDEX IF NOT EXISTS projects_owner ON projects(owner);CREATE INDEX IF NOT EXISTS lib_owner ON library(owner);PRAGMA wal_autocheckpoint=256;PRAGMA journal_size_limit=4194304;',
)
// Version numbers count verified snapshots only. rev also advances on drafts and publication.
db.exec(`CREATE TABLE IF NOT EXISTS versions(
 pid TEXT NOT NULL, num INTEGER NOT NULL, saved INTEGER NOT NULL,
 kind TEXT NOT NULL, source TEXT NOT NULL, PRIMARY KEY(pid,num)
) WITHOUT ROWID;
INSERT INTO versions(pid,num,saved,kind,source)
 SELECT id,1,updated,'已有版本',source FROM projects p
 WHERE source IS NOT NULL AND NOT EXISTS(SELECT 1 FROM versions v WHERE v.pid=p.id);`)
const projectLimit = 100
function capacity(owner, p, day) {
  if (usedBytes() >= 256 * 1024 * 1024) return '全站存储已达上限，暂时停止生成'
  if (!p && get('SELECT count(*) n FROM projects WHERE owner=?', owner).n >= projectLimit)
    return '当前会话已达 ' + projectLimit + ' 个项目，请继续修改已有项目'
  if (!p && get('SELECT count(*) n FROM projects').n >= 1000) return '全站项目已达上限'
  if (get("SELECT 1 FROM runs WHERE owner=? AND status='进行中'", owner)) return '已有任务正在进行'
  if (active.size >= 4 || get('SELECT count(*) n FROM runs WHERE day=?', day).n >= 500)
    return '已达到演示容量'
}

const presets = JSON.parse(readFileSync(new URL('./dist/h5.json', import.meta.url), 'utf8'))
const mock = fixture ? await import('./fixtures.mjs') : null
const quota = quotaReader()
const ideaSystem = readFileSync(new URL('./home-ideas.txt', import.meta.url), 'utf8').trim()

const store = { db, get, run, active, presets, visibleTemplate }
const provider = { hy, apiKey, model, price, url: e.OPENAI_BASE_URL }
const { snapshot, commitSource, rebuildSource } = createVersions({ db, get, run, check, active })
const { quote, repairPack } = createRequests({
  store,
  config: { fixture, hy, model, ready, mock },
  budget: { price, repairBudget, maxInputBytes, inputSize },
  id,
  sign,
  check,
})
const { suggest, homeIdeas, takeCall, modelDay, callLimit, isSuggesting } = createSuggestions({
  store,
  provider,
  fingerprint,
  check,
  ideaSystem,
})
const generate = createGenerator({ store, provider, check, fits, snapshot, modelDay, callLimit })
function reserve(owner, pid, network, pack, day) {
  const q = pack.q
  if (
    !hy &&
    q.max &&
    (get('SELECT sum(price) n FROM runs WHERE day=?', day).n + q.max > daily ||
      get('SELECT id FROM runs WHERE settled=0'))
  )
    return '额度不足或费用待对账'
  if (hy && q.max) {
    const reason = pack.resume ? null : takeCall(owner, network, day)
    if (reason) return reason
    run('INSERT INTO model_calls VALUES(?,?,?,?)', q.key, network, Date.now(), pack.n)
  }

  run(
    'INSERT INTO runs VALUES(?,?,?,?,?,?,?,?)',
    q.key,
    pid,
    owner,
    day,
    q.max,
    Number(!q.max),
    '[]',
    '进行中',
  )
}
const jobs = scheduler({
  maxQuote: hy ? price(maxInputBytes, 14500) + repairBudget : 140000,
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
})
const packed = new Map()
const files = new Map(
  [
    'index.html',
    'app.js',
    'src/web/client.js',
    'src/web/marketplace.js',
    'src/web/queue-panel.js',
    'src/web/release.js',
    'src/web/selection.js',
    'src/web/timeline.js',

    'style.css',
    'runtime.js',
    'agents.mjs',
    ...readdirSync(new URL('./assets/', import.meta.url)).map((f) => 'assets/' + f),
  ].map((f) => ['/' + f, readFileSync(new URL(f, import.meta.url))]),
)
const edge = e.EDGE_ORIGIN || ''
const { checkEdge, checkRegions } = createProbes({ edge, ip, publicPort, check })
const studioHosts = new Map(
  [new URL(origin).host, ip, ...(e.STUDIO_HOSTS || '').split(',').filter(Boolean)].map((host) => [
    host,
    'http://' + host,
  ]),
)
function listen(pub) {
  const endpoint = new URL(pub ? site : origin)
  return http
    .createServer(async (req, res) => {
      let path = req.url
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader(
        'Content-Security-Policy',
        'frame-src ' +
          site +
          "; default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
      )
      res.setHeader('X-Content-Type-Options', 'nosniff')
      const send = (obj, status = 200, type = 'application/json') => {
        res.writeHead(status, { 'Content-Type': type + '; charset=utf-8' })
        res.end(Buffer.isBuffer(obj) ? obj : JSON.stringify(obj))
      }
      const localize = (msg) => failure(msg, req.headers['accept-language'])
      const fail = (error, status = 400, code) => {
        const problem = id().slice(0, 10)
        const issue = failure(error, req.headers['accept-language'], code)
        console.warn(
          JSON.stringify({
            ts: Date.now(),
            problem,
            status,
            code: issue.code,
            op: path.match(/^\/api\/([a-z-]+)$/)?.[1] || 'http',
          }),
        )
        if (res.headersSent) return res.end(JSON.stringify({ problem, ...issue }) + '\n')
        send({ error, problem, ...issue }, status)
      }
      try {
        const trusted =
          e.TLS_PROXY === '1' &&
          /^172\.(1[6-9]|2[0-9]|3[01])\.\d+\.1$/.test(req.socket.remoteAddress.replace(/^::ffff:/, '')) &&
          req.headers['x-forwarded-proto'] === 'https'
        const host = req.headers.host
        const secure = trusted && !pub && studioHosts.has(host) && host !== endpoint.host && host !== ip
        const requestOrigin = secure ? 'https://' + host : studioHosts.get(host)
        const preview = secure ? requestOrigin + ':4443' : site
        if (secure)
          res.setHeader(
            'Content-Security-Policy',
            'frame-src ' +
              preview +
              "; default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
          )
        if (pub ? req.headers.host !== endpoint.host : !requestOrigin) return fail('地址不匹配', 403)
        const domain = !pub && req.headers.host !== endpoint.host && req.headers.host !== ip
        const prefix = domain ? '/appstudio' : ''
        if (domain) {
          if (path === '/appstudio' || path.startsWith('/appstudio?')) {
            res.writeHead(308, { Location: '/appstudio/' + path.slice(10) })
            return res.end()
          }
          if (!path.startsWith('/appstudio/')) {
            res.writeHead(404, { 'Content-Type': 'text/plain' })
            return res.end('Not Found')
          }
          path = path.slice(prefix.length)
        }
        const owner = req.headers.cookie?.match(/(?:^|; )studio=([a-f0-9]{48})(?:;|$)/)?.[1]
        const client = (trusted && req.headers['x-real-ip']) || req.socket.remoteAddress
        if (pub && tooFast('site:' + client, 360)) return fail('访问太频繁，请稍后重试', 429)
        if (req.method === 'GET') {
          if (!pub && /^\/api\/events\/[a-f0-9]{48}$/.test(path))
            return jobs.subscribe(path.slice(-48), owner, res)
          if ((pub && path === '/frame') || (!pub && ['/editor.js', '/editor.css'].includes(path))) {
            if (path === '/frame') {
              res.setHeader(
                'Content-Security-Policy',
                policy +
                  '; sandbox allow-scripts; frame-ancestors ' +
                  [
                    ...studioHosts.values(),
                    ...(e.TLS_PROXY
                      ? (e.STUDIO_HOSTS || '')
                          .split(',')
                          .filter(Boolean)
                          .map((h) => 'https://' + h)
                      : []),
                  ].join(' ') +
                  ' ' +
                  site,
              )
              res.setHeader(
                'Permissions-Policy',
                'camera=(),microphone=(),geolocation=(),payment=(),usb=(),display-capture=()',
              )
            }
            if (!packed.has(path))
              packed.set(path, gzipSync(path === '/frame' ? shell() : readFileSync('dist' + path)))
            res.setHeader('Cache-Control', 'public,max-age=300')
            res.setHeader('Content-Encoding', 'gzip')
            return send(
              packed.get(path),
              200,
              path === '/frame' ? 'text/html' : path.endsWith('css') ? 'text/css' : 'text/javascript',
            )
          }
          if (
            files.has(path) &&
            path !== '/index.html' &&
            (!pub || (!path.startsWith('/src/') && !['/agents.mjs', '/app.js'].includes(path)))
          )
            return send(
              files.get(path),
              200,
              path.endsWith('.jpg') ? 'image/jpeg' : path.endsWith('.css') ? 'text/css' : 'text/javascript',
            )
          if (pub) {
            const m = path.match(/^\/(s|data)\/([a-f0-9]{48})$/)
            if (!m) return fail('不存在', 404)
            const row = get('SELECT published FROM projects WHERE id=?', m[2])
            if (!row?.published) return fail('未发布或已下线', 410)
            return m[1] === 's'
              ? send(
                  Buffer.from(files.get('/index.html').toString().replace('/app.js', '/runtime.js')),
                  200,
                  'text/html',
                )
              : send(JSON.parse(row.published))
          }
          if (path === '/api/session') {
            if (!owner)
              res.setHeader(
                'Set-Cookie',
                'studio=' +
                  id() +
                  '; Max-Age=2592000; Path=' +
                  prefix +
                  '/api; SameSite=Strict; HttpOnly' +
                  (secure ? '; Secure' : ''),
              )
            return send({ site: preview, hy })
          }
          if (path === '/' || path === '/?tab=mine' || path === '/?tab=community')
            return send(
              prefix
                ? Buffer.from(
                    files
                      .get('/index.html')
                      .toString()
                      .replaceAll('="/', '="' + prefix + '/'),
                  )
                : files.get('/index.html'),
              200,
              'text/html',
            )
          return fail('不存在', 404)
        }
        if (
          pub ||
          !owner ||
          req.method !== 'POST' ||
          req.headers.origin !== requestOrigin ||
          req.headers['content-type'] !== 'application/json'
        )
          return fail('无权限', 403)
        let raw = ''
        req.setEncoding('utf8')
        for await (const c of req) {
          raw += c
          if (bytes(raw) > 260000) return fail('请求超过 260000 字节', 413)
        }
        const b = JSON.parse(raw),
          op = path.slice(5)
        if (!path.startsWith('/api/')) return fail('不存在', 404)
        const p = b.pid && get('SELECT * FROM projects WHERE id=? AND owner=?', b.pid, owner)
        if (b.pid && !p) return fail('无权限', 403)
        if (!fixture && b.local === true) return fail('仅支持DeepSeek，请刷新工作台')
        if (op === 'ideas') return send({ items: await homeIdeas() })
        if (op === 'edge') {
          check(p?.published && p.rev === b.rev, '发布版本已改变')
          if (tooFast('edge:' + client, 4)) return fail('请求频繁', 429)
          return send(await checkEdge(p.id, p.published))
        }
        if (op === 'regions') {
          check(b.consent === true && p?.published && p.rev === b.rev, '请先完成验证并刷新项目')
          if (tooFast('regions:' + client, 2) || tooFast('regions-global', 5))
            return fail('访问太频繁，请稍后重试', 429)
          res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' })
          try {
            await checkRegions(p.id, res, edge && b.edge === true)
          } catch (err) {
            if (!res.destroyed)
              res.end(
                JSON.stringify({
                  warning: err.message.includes('限流')
                    ? '检测服务限流，请稍后重试'
                    : '地区检测暂不可用，未确认的地区可稍后重测',
                }) + '\n',
              )
          }
          return
        }
        if (op === 'quota') return send({ quota: hy ? await quota() : null })
        if (['prepare', 'enqueue', 'edit', 'quote', 'create', 'template-save'].includes(op))
          guardInput(b.prompt)
        if (['prepare', 'enqueue', 'suggest'].includes(op)) guardInput(b.target)
        if (op === 'suggest') return send(await suggest(p, b, owner, client))
        if (
          ['draft', 'save', 'restore', 'template-save', 'publish'].includes(op) &&
          usedBytes() >= 256 * 1024 * 1024 &&
          !(op === 'draft' && b.draft === null)
        )
          return fail('存储额度不足，原版本仍可用', 507)
        if (
          [
            'continue',
            'repair',
            'prepare',
            'enqueue',
            'pause',
            'resume',
            'clear',
            'stop',
            'edit',
            'remove',
            'answer',
            'approve',
          ].includes(op)
        ) {
          if (usedBytes() >= 256 * 1024 * 1024 && op === 'enqueue') return fail('存储额度不足', 507)
          return send(jobs.mutate(op, owner, b, p, client))
        }
        if (op === 'templates')
          return send([
            ...presets,
            // 广场只加载卡片信息，预览时再按权限读取单份源码。
            ...all(
              `SELECT id,title,prompt,shared,owner=? AS mine,
                json_extract(source,'$.header.title') AS heading,
                json_extract(source,'$.header.color') AS color
              FROM library WHERE owner=? OR shared=1 ORDER BY rowid DESC`,
              owner,
              owner,
            ),
          ])
        if (op === 'template-preview') {
          const template = visibleTemplate(b.id, owner)
          check(template, '模板不可用')
          return send({ source: template.source })
        }
        if (op === 'template-save') {
          const streaming = req.headers.accept === 'application/x-ndjson'
          const step = (index, detail) => {
            if (streaming) res.write(JSON.stringify({ index, detail }) + '\n')
          }
          const available = () => {
            const current = get('SELECT rev,draft FROM projects WHERE id=? AND owner=?', p?.id || '', owner)
            check(
              p?.source && current && !current.draft && current.rev === b.rev && !active.has(p.id),
              '请先完成验证并刷新项目',
            )
            check(get('SELECT count(*) n FROM library WHERE owner=?', owner).n < 20, '当前会话最多 20 个模板')
          }
          available()
          check(
            typeof b.title === 'string' &&
              typeof b.prompt === 'string' &&
              b.title.trim() &&
              b.title.length <= 36 &&
              b.prompt.trim() &&
              b.prompt.length <= 1200,
            '名称或提示词无效',
          )
          if (streaming) res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' })
          step(0, '检查模板名称、提示词和源码副本')
          const { title, prompt, copy, masked } = prepareTemplateSnapshot(b, p.source, (detail) =>
            step(1, detail),
          )
          assertScope(prompt)
          step(2, '敏感凭据检查通过')
          if (sourceApp(copy)) {
            validateFiles(copy.files)
            if (tooFast('build:' + client, 3) || tooFast('build:global', 12)) return fail('构建过于频繁', 429)
            Object.assign(copy, await rebuildSource(copy))
          } else verifier(copy)
          step(
            3,
            copy.interactionPending
              ? REVIEW_STATUS
              : sourceApp(copy)
                ? '编译与隔离预览通过'
                : '组件结构校验通过',
          )
          const source = encode(copy)
          check(fits(source) && usedBytes() + bytes(source) < 256 * 1024 * 1024, '存储额度不足')
          available()
          if (res.destroyed) return
          const tid = id()
          run(
            'INSERT INTO library(id,owner,title,prompt,source,shared) VALUES(?,?,?,?,?,?)',
            tid,
            owner,
            title,
            prompt,
            source,
            b.publish === true ? 1 : 0,
          )
          const saved = { id: tid, masked, title }
          return streaming ? res.end(JSON.stringify(saved) + '\n') : send(saved)
        }
        if (op === 'template-remove') {
          check(run('DELETE FROM library WHERE owner=? AND id=?', owner, b.id).changes, '模板不存在')
          return send({})
        }
        if (op === 'list') {
          if (!b.summary)
            return send(
              all(
                'SELECT id,rev,updated,published IS NOT NULL AS live,source FROM projects WHERE owner=? ORDER BY updated DESC LIMIT ?',
                owner,
                projectLimit,
              ),
            )
          const rows = all(
            `SELECT id,rev,updated,published IS NOT NULL AS live,source IS NULL AS unfinished,
 json_extract(source,'$.header.title') title,
 json_extract(published,'$.header.title') liveTitle,
 CASE WHEN published IS NOT NULL AND (published<>source OR draft IS NOT NULL) THEN 1 ELSE 0 END pendingChanges,
 (SELECT json_extract(log,'$[0].generatedTitle') FROM runs WHERE pid=projects.id ORDER BY rowid DESC LIMIT 1) planned,
 coalesce((SELECT json_extract(body,'$.prompt') FROM agent_tasks WHERE pid=projects.id ORDER BY seq LIMIT 1),
 (SELECT json_extract(log,'$[0].text') FROM runs WHERE pid=projects.id ORDER BY rowid LIMIT 1)) idea
 FROM projects WHERE owner=? ORDER BY updated DESC,rowid DESC LIMIT ?`,
            owner,
            projectLimit,
          )
          return send(
            rows.map((row) => {
              const title = shortTitle(row)
              delete row.idea
              delete row.planned
              return { ...row, title, url: row.live ? site + '/s/' + row.id : null }
            }),
          )
        }
        if (op === 'get' && p) {
          const queue = jobs.view(p.id)
          if (!active.has(p.id) && !p.draft && hy) {
            const stopped = get(
              "SELECT substr(r.id,1,12) trace FROM runs r JOIN agent_tasks t ON t.runid=r.id WHERE r.pid=? AND r.status='已停止' AND t.status='cancelled' ORDER BY r.rowid DESC LIMIT 1",
              p.id,
            )
            if (stopped)
              try {
                queue.continue = {
                  trace: stopped.trace,
                  max: repairPack(owner, p, stopped.trace, true).q.max,
                }
              } catch {}
            const last = get(
              "SELECT substr(runid,1,12) trace FROM agent_tasks WHERE pid=? AND status='failed' ORDER BY seq DESC LIMIT 1",
              p.id,
            )
            if (last)
              try {
                queue.repair = { trace: last.trace, max: repairPack(owner, p, last.trace).q.max }
              } catch {}
          }
          if (queue.reason) queue.failure = { ...localize(queue.reason), problem: queue.problem }
          return send({
            pid: p.id,
            queue,
            versions: all('SELECT num,saved,kind FROM versions WHERE pid=? ORDER BY num DESC', p.id),
            rev: p.rev,
            source: p.source,
            draft: p.draft,
            url: p.published ? site + '/s/' + p.id : null,
            active: active.has(p.id),
            runs: all(
              'SELECT substr(id,1,12) trace,log,status,price,settled FROM runs WHERE pid=? ORDER BY rowid DESC LIMIT 15',
              p.id,
            )
              .reverse()
              .map((r) =>
                ['进行中', '已停止'].includes(r.status) || delivered(r.status)
                  ? r
                  : { ...r, failure: localize(r.status) },
              ),
          })
        }
        if (op === 'create' && e.BIND === '0.0.0.0') return fail('工作台已升级，请刷新页面后提交', 409)
        if (op === 'create' && b.key) {
          const old = get('SELECT pid FROM runs WHERE id=? AND owner=?', b.key, owner)
          if (old) return send(old)
        }
        if (p && op === 'cancel') return send(jobs.mutate('stop', owner, b, p, client))
        if (p && (p.rev !== b.rev || active.has(p.id)))
          return fail('版本已更新或任务正在进行，请重新打开项目', 409)
        if (op === 'quote' || op === 'create') {
          check(b.context == null, '上下文参数无效')
          const pack = quote(owner, b, p),
            q = pack.q
          if (op === 'quote') return send(q)
          if (
            b.key !== q.key ||
            !Number.isSafeInteger(q.expires) ||
            Date.now() > q.expires ||
            q.expires > Date.now() + 600000
          )
            return fail('估算失效，请重新输入确认', 409)
          const day = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
          const blocked = capacity(owner, p, day)
          if (blocked) return fail(blocked, 429)
          if (
            !hy &&
            q.max &&
            (get('SELECT sum(price) n FROM runs WHERE day=?', day).n + q.max > daily ||
              get('SELECT id FROM runs WHERE settled=0'))
          )
            return fail('额度不足或费用待对账', 429)
          const pid = p?.id || id(),
            ctrl = new AbortController()
          db.exec('BEGIN IMMEDIATE')
          try {
            const reason = reserve(owner, pid, fingerprint(client), pack, day)
            if (reason) {
              db.exec('ROLLBACK')
              return fail(reason, 429)
            }
            if (!p) run('INSERT INTO projects VALUES(?,?,0,NULL,NULL,NULL,?)', pid, owner, Date.now())
            db.exec('COMMIT')
          } catch (err) {
            db.exec('ROLLBACK')
            throw err
          }
          active.set(pid, ctrl)
          if (req.headers.accept === 'application/x-ndjson') {
            res.writeHead(202, { 'Content-Type': 'application/x-ndjson; charset=utf-8' })
            const emit = (data) => {
              if (!res.destroyed) res.write(JSON.stringify(data) + '\n')
            }
            emit({ pid })
            await generate(owner, pid, pack, ctrl, emit)
            return res.end()
          }
          void generate(owner, pid, pack, ctrl)
          return send({ pid }, 202)
        }
        if (!p?.source) return fail('项目尚未生成')
        if (op === 'draft') {
          if (b.draft !== null) {
            if (bytes(b.draft) > (sourceApp(JSON.parse(p.source)) ? 90000 : 16384))
              return fail('草稿超过容量限制，请减少内容', 413)
            const obj = JSON.parse(b.draft)
            check(
              typeof b.draft === 'string' &&
                obj &&
                Object.keys(obj).sort().join() ===
                  Object.keys(JSON.parse(p.source).files || JSON.parse(p.source))
                    .sort()
                    .join() &&
                Object.values(obj).every((x) => typeof x === 'string'),
              '草稿无效',
            )
          }
          run('UPDATE projects SET draft=?,rev=rev+1 WHERE id=?', b.draft, p.id)
          return send({ rev: p.rev + 1 })
        }
        if (op === 'restore') {
          check(!p.draft, '请先保存或撤销草稿')
          check(Number.isSafeInteger(b.num) && b.num > 0, '无效版本')
          const old = get('SELECT source FROM versions WHERE pid=? AND num=?', p.id, b.num)
          check(old, '目标版本不存在')
          return send(commitSource(p, old.source, '回滚自 V' + b.num))
        }
        if (op === 'save') {
          const files = JSON.parse(b.code),
            base = JSON.parse(p.source)
          if (bytes(b.code) > (sourceApp(JSON.parse(p.source)) ? 90000 : 16384))
            return fail('页面定义超过 16 KiB', 413)
          if (sourceApp(base)) {
            validateFiles(files)
            if (tooFast('build:' + client, 3) || tooFast('build:global', 12)) return fail('构建过于频繁', 429)
            const rebuilt = await rebuildSource({ ...base, files })
            const next = encode(rebuilt)
            check(fits(next), '源码过大')
            const saved = commitSource(
              p,
              next,
              rebuilt.interactionPending ? '手动保存 · 交互待确认' : '手动保存',
            )
            return send({ ...saved, interactionPending: rebuilt.interactionPending })
          }
          verifier(files, base, Object.keys(base))
          return send(commitSource(p, encode(files), '手动保存'))
        }
        if (op === 'publish' || op === 'offline') {
          // 发布复用项目快照，不另设在线数量配额。保留会话归属、版本、草稿和存储检查。
          if (op === 'publish') {
            check(!p.draft, '请先验证草稿')
            if (!sourceApp(JSON.parse(p.source))) verifier(JSON.parse(p.source))
          }
          run(
            'UPDATE projects SET published=?,rev=rev+1 WHERE id=?',
            op === 'publish' ? p.source : null,
            p.id,
          )
          return send({ url: op === 'publish' ? site + '/s/' + p.id : null, rev: p.rev + 1 })
        }
        return fail('不存在', 404)
      } catch (err) {
        if (['SEC_001', 'SEC_002', 'SCOPE_002'].includes(err.code)) return fail(err.message, 422, err.code)
        return fail(
          err instanceof SyntaxError
            ? 'JSON 格式错误，请检查草稿'
            : /^[\u4e00-\u9fa5]/.test(err.message)
              ? err.message
              : '操作失败',
        )
      }
    })
    .listen(pub ? publicPort : port, e.BIND || '127.0.0.1')
}
listen(true)
listen(false).on('listening', () => console.log(origin))

// 模拟DeepSeek返回和用量回执，验证限流、预算预留、幂等与重启场景。
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'
const dir = mkdtempSync(join(tmpdir(), 'studio-test-')),
  db = join(dir, 'test.db'),
  origin = 'http://127.0.0.1:3638'
const mock = join(dir, 'mock.mjs')
writeFileSync(
  mock,
  `
import fs from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
const read=fs.readFileSync
fs.readFileSync=(p,...args)=>p==='/run/secrets/hy'?'fake':read(p,...args)
syncBuiltinESMExports()
global.fetch=async(url,opts)=>{
 const b=JSON.parse(opts.body)
 if(b.max_tokens!==14500||b.model!=='ep-test'||b.thinking.type!=='disabled')throw Error()
 await new Promise(r=>setTimeout(r,130))
 const nl=String.fromCharCode(10)
 const content=['演示','交互验收','@@App.tsx','function App(){return <button>演示</button>}','@@style.css','body{color:red}'].join(nl)
 return new Response('data: '+JSON.stringify({usage:{prompt_tokens:202,completion_tokens:50},choices:[{delta:{content}}]})+nl+nl+'data: [DONE]'+nl+nl)
}
`,
)
let child
async function done(post, ref) {
  for (let i = 0; i < 120; i++) {
    const s = await post('get', ref)
    if (!s.active) {
      assert.equal(s.runs[0].status, '验证通过')
      return
    }
    await wait(250)
  }
  throw Error('timeout')
}
async function start() {
  child = spawn(process.execPath, ['--import', pathToFileURL(mock).href, 'server.mjs'], {
    env: {
      ...process.env,
      BIND: '127.0.0.1',
      DB: db,
      PORT: '3638',
      PUBLIC_PORT: '4638',
      PUBLIC_IP: '127.0.0.1',
      MODEL_ENABLED: 'yes',
      OPENAI_MODEL: 'ep-test',
      OPENAI_BASE_URL: 'https://tokenhub.tencentmaas.com/v1',
      INPUT_PRICE: '1',
      OUTPUT_PRICE: '4',
    },
  })
  child.stderr.pipe(process.stderr)
  await once(child.stdout, 'data')
}
async function stop() {
  child.kill()
  await once(child, 'exit')
}
async function session() {
  const cookie = (await fetch(origin + '/api/session')).headers.get('set-cookie').split(';')[0]
  return async (op, b, status = 200) => {
    const r = await fetch(origin + '/api/' + op, {
      method: 'POST',
      headers: {
        origin,
        cookie,
        'content-type': 'application/json',
        'X-Forwarded-For': '192.0.2.' + Math.floor(Math.random() * 200),
      },
      body: JSON.stringify(b),
    })
    const data = await r.json()
    assert.equal(r.status, status, JSON.stringify(data).slice(0, 120))
    return data
  }
}
try {
  await start()
  const a = await session(),
    b = await session(),
    prompt = '做一个网站'
  const q = await a('quote', { prompt }),
    r = await b('quote', { prompt })
  assert(q.max > 0)
  const ref = await a('create', q, 202)
  await b('create', r, 429)
  assert.deepEqual(await a('create', q), ref)
  await done(a, ref)
  assert.equal((await a('get', ref)).runs[0].price, 402)
  const testDb = new DatabaseSync(db)
  const row = testDb.prepare('SELECT id,source,rev FROM projects WHERE id=?').get(ref.pid)
  const portfolio = JSON.parse(row.source)
  portfolio.files['style.css'] += '/*' + '测试'.repeat(8000) + '*/'
  testDb.prepare('UPDATE projects SET source=? WHERE id=?').run(JSON.stringify(portfolio), row.id)
  const scoped = await a('prepare', {
    pid: row.id,
    rev: row.rev,
    target: '选区 1,2,80,25 / 390×844 BUTTON:1',
    prompt: '1. 改个水果的名字',
  })
  assert.ok(scoped.estimate.bytesIn < 3000)
  const large = await a('prepare', {
    pid: row.id,
    rev: row.rev,
    target: '选区 1,2,80,25 / 390×844 BUTTON:1',
    prompt: '调整按钮圆角',
  })
  assert.ok(large.estimate.bytesIn > 38500)
  testDb.close()
  await done(b, await b('create', r, 202))
  await stop()
  await start()
  const c = await session()
  await done(c, await c('create', await c('quote', { prompt }), 202))
  await c('quote', { prompt, local: true }, 400)
  assert.equal((await a('quota', {})).quota, null)
  await stop()
  const sql = new DatabaseSync(db)
  sql.exec(
    'UPDATE model_calls SET tokens=200000; UPDATE runs SET settled=0,price=350000 WHERE id IN (SELECT id FROM model_calls)',
  )
  const seed = sql.prepare('SELECT owner,network,day FROM attempts ORDER BY rowid LIMIT 1').get()
  for (let i = 0; i < 5; i++)
    sql.prepare('INSERT INTO attempts VALUES(?,?,?,?)').run(seed.owner, seed.network, seed.day, Date.now())
  sql.close()
  await start()
  const d = a
  const fresh = await d('quote', { prompt })
  assert.equal(fresh.rounds, 21)
  assert.equal(fresh.estimate.repairs, 20)
  assert.equal(fresh.max - fresh.high, 1200000)
  await done(d, await d('create', fresh, 202))
  const limits = new DatabaseSync(db)
  // 模拟历史用量与日限边界，不调用真实模型。
  const insert = limits.prepare('INSERT INTO attempts VALUES(?,?,?,0)')
  insert.run(seed.owner, seed.network, '2000-01-01')
  limits.exec('BEGIN')
  for (let i = 9; i < 1999; i++) insert.run(seed.owner, seed.network, seed.day)
  limits.exec('COMMIT')
  await done(d, await d('create', await d('quote', { prompt }), 202))
  assert.equal(limits.prepare('SELECT count(*) n FROM attempts WHERE day=?').get(seed.day).n, 2000)
  limits.close()
  const blocked = await d('create', await d('quote', { prompt }), 429)
  assert.match(blocked.error, /全站今日已达 2000 次/)
  console.log('PASS ninth IP call, seventh session call, global daily limit')
  console.log(
    'PASS TokenHub concurrency, idempotency, token cost, no per-minute model cap, reject legacy mode and no lockout from pending costs or historical tokens',
  )
} finally {
  if (child?.exitCode === null && !child.killed) await stop()
  rmSync(dir, { recursive: true, force: true })
}

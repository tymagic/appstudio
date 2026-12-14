// 通过真实 HTTP 请求检查会话隔离、版本冲突和发布生命周期。
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { strict as assert } from 'node:assert'
import { createServer } from 'node:http'
import { verifier } from '../../agents.mjs'
import { planner, executor, templates } from '../../fixtures.mjs'
import { setTimeout as wait } from 'node:timers/promises'
for (const [type, , prompt] of templates) {
  const def = executor(prompt, null, planner(prompt))
  assert.equal(verifier(def).header.type, type)
  assert.throws(() => verifier({ ...def, shell: 'x' }))
}
const example = executor('摄影作品集', null, planner('摄影作品集'))
assert.throws(() =>
  verifier({ ...example, header: { ...example.header, title: '改动' } }, example, ['gallery']),
)
assert.throws(() => planner('需要在线付款'))
console.log('PASS planner, executor, verifier, scope')
let calls = 0,
  mode = 'ok'
const mock = createServer(async (req, res) => {
  calls++
  const current = mode
  if (current === 'wait') await wait(500)
  res.end(
    JSON.stringify({
      usage: current === 'missing' ? undefined : { prompt_tokens: 120, completion_tokens: 20 },
      choices: [{ message: { content: JSON.stringify(example) } }],
    }),
  )
}).listen(3529, '127.0.0.1')
const origin = 'http://127.0.0.1:3528',
  site = 'http://127.0.0.1:4528'
const server = spawn(process.execPath, ['server.mjs'], {
  env: {
    ...process.env,
    STUDIO_TEST_FIXTURE: '1',
    BIND: '127.0.0.1',
    DB: ':memory:',
    PUBLIC_IP: '127.0.0.1',
    PORT: '3528',
    PUBLIC_PORT: '4528',
    MODEL_ENABLED: 'yes',
    OPENAI_API_KEY: 'fake',
    OPENAI_BASE_URL: 'http://127.0.0.1:3529',
    OPENAI_MODEL: 'mock',
    INPUT_PRICE: '2',
    OUTPUT_PRICE: '6',
    DAILY_CNY: '1',
  },
})
try {
  await once(server.stdout, 'data')
  const cookie = (await fetch(origin + '/api/session')).headers.get('set-cookie').split(';')[0]
  async function post(op, b, expect = 200, c = cookie) {
    const res = await fetch(origin + '/api/' + op, {
      method: 'POST',
      headers: { origin, cookie: c, 'Content-Type': 'application/json' },
      body: JSON.stringify(b),
    })
    const data = await res.json()
    assert.equal(res.status, expect, op + ' ' + JSON.stringify(data))
    return data
  }
  async function done(ref) {
    for (let i = 0; i < 50; i++) {
      const s = await post('get', ref)
      if (!s.active) return s
      await wait(30)
    }
    throw Error('timeout')
  }
  const expired = await post('quote', { prompt: '做一个作品集', expires: 1 })
  await post('create', expired, 409)
  const q = await post('quote', { prompt: '做一个创意产品' })
  assert.equal(calls, 0)
  assert(q.max > 0)
  await post('create', { ...q, prompt: '修改报价' }, 409)
  const ref = await post('create', q, 202)
  assert.deepEqual(await post('create', q), ref)
  const s = await done(ref)
  assert.equal(calls, 1)
  assert.equal(s.runs[0].price, 360)
  await post('get', ref, 403, 'studio=' + 'a'.repeat(48))
  await post('publish', { ...ref, rev: 0 }, 409)
  const published = await post('publish', { ...ref, rev: s.rev })
  assert.equal(published.url, site + '/s/' + ref.pid)
  assert.equal((await fetch(published.url)).status, 200)
  const [live] = await post('list', { summary: true })
  assert.equal(live.url, published.url)
  assert.equal(live.pendingChanges, 0)
  assert.deepEqual(await post('list', { summary: true }, 200, 'studio=' + 'a'.repeat(48)), [])
  assert.equal((await fetch(site + '/api/session')).status, 404)
  // 作品域不能读取工作台模块，两个域均不能下载服务端代码。
  assert.equal((await fetch(origin + '/src/web/client.js')).status, 200)
  assert.equal((await fetch(site + '/src/web/client.js')).status, 404)
  for (const host of [site, origin]) assert.equal((await fetch(host + '/src/api/generation.mjs')).status, 404)
  await post('offline', { ...ref, rev: published.rev })
  assert.equal((await fetch(published.url)).status, 410)
  assert.equal((await post('list', { summary: true }))[0].url, null)
  const original = await post('get', ref)
  const rejected = await post(
    'template-save',
    { ...ref, rev: original.rev, title: '测试', prompt: 'api_key=mocksecret1234567' },
    400,
  )
  assert.equal(rejected.code, 'TEMPLATE_001')
  const saved = await post('template-save', {
    ...ref,
    rev: original.rev,
    title: '独立副本',
    prompt: '自定义画廊',
  })
  const other = 'studio=' + 'a'.repeat(48)
  assert(!(await post('templates', {}, 200, other)).some((t) => t.id === saved.id))
  await post('quote', { seed: saved.id, prompt: '自定义画廊' }, 400, other)
  await post('template-remove', { id: saved.id }, 400, other)
  await post('template-preview', { id: saved.id }, 400, other)
  const shared = await post('template-save', {
    ...ref,
    rev: original.rev,
    title: '公开模板',
    prompt: '公开画廊',
    publish: true,
  })
  const listing = (await post('templates', {}, 200, other)).find((t) => t.id === shared.id)
  assert.equal(listing.mine, 0)
  assert(!('owner' in listing || 'source' in listing))
  assert.equal((await post('template-preview', { id: shared.id }, 200, other)).source, original.source)
  await post('quote', { seed: shared.id, prompt: '公开画廊' }, 200, other)
  await post('template-remove', { id: shared.id }, 400, other)
  await post('template-remove', { id: shared.id })
  await post('template-preview', { id: shared.id }, 400, other)
  await post('quote', { seed: shared.id, prompt: '公开画廊' }, 400, other)
  const copy = await post('quote', { seed: saved.id, prompt: '自定义画廊' })
  const response = await fetch(origin + '/api/create', {
    method: 'POST',
    headers: { origin, cookie, 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
    body: JSON.stringify(copy),
  })
  const events = (await response.text())
    .trim()
    .split('\n')
    .map((x) => JSON.parse(x))
  assert.notEqual(events[0].pid, ref.pid)
  assert.deepEqual(
    events.filter((e) => e.role === '初始化').map((e) => e.text),
    ['已核对项目归属和需求安全范围', '已加载模板快照'],
  )
  assert.deepEqual(
    events.filter((x) => x.file).map((x) => x.file),
    ['header', 'gallery'],
  )
  assert.equal(events.at(-1).role, '验证')
  assert.equal((await done({ pid: events[0].pid })).source, original.source)
  await post('template-remove', { id: saved.id })
  console.log('PASS template ownership, clone snapshot, stream order')
  console.log('PASS pricing, replay, conflict, isolation, release')
  mode = 'wait'
  const second = await post('create', await post('quote', { prompt: '新的产品' }), 202)
  await wait(70)
  await post('cancel', second)
  assert.equal((await done(second)).runs[0].status, '已停止')
  const pending = await post('quote', { prompt: '另一个产品' })
  await post('create', pending, 429)
  const free = await post('create', await post('quote', { prompt: '做一个倒计时器' }), 202)
  assert.equal((await done(free)).runs[0].price, 0)
  console.log('PASS stop, outstanding cost guard, free path')
  await post('draft', { ...free, rev: 1, draft: '中'.repeat(6000) }, 413)
  await post('draft', { ...free, rev: 1, draft: '超'.repeat(17000) }, 413)
  const links = []
  let first
  for (let i = 0; i < 6; i++) {
    const t = await post('create', await post('quote', { prompt: '做一个报价工具' }), 202)
    const item = await done(t)
    if (i === 0) first = t
    const release = await post('publish', { ...t, rev: item.rev })
    links.push(release.url)
    if (i === 3) assert.equal((await post('publish', { ...t, rev: release.rev })).url, release.url)
  }
  assert.equal((await post('list', {})).length, 10)
  const eleventh = await post('create', await post('quote', { prompt: '任务清单' }), 202)
  await done(eleventh)
  assert.equal((await post('list', { summary: true })).length, 11)
  for (const url of links) assert.equal((await fetch(url)).status, 200)
  await post('offline', { ...first, rev: 2 })
  assert.equal((await fetch(links[0])).status, 410)
  assert.equal((await fetch(links[3])).status, 200)
  await post('publish', { ...free, rev: 1 })
  assert.equal((await post('list', {})).filter((x) => x.live).length, 6)
  console.log('PASS byte limits, project ceiling, six live sites, stable republish URLs and isolated offline')
} finally {
  server.kill()
  mock.closeAllConnections()
  mock.close()
}

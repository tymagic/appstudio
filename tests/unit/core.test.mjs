// 只验证模块契约。替换传输层，测试不能读取真实密钥或调用计费接口。
import test from 'node:test'
import assert from 'node:assert/strict'
import { query, quotaReader, parseQuota } from '../../quota.mjs'
import { inspect, guardInput } from '../../queue.mjs'
import { generatedNames } from '../../project-contract.mjs'
import { validateFiles } from '../../check.mjs'
import {
  restoreCheck,
  beforeEmptyPatch,
  beforeRepeatedEntry,
  patchFiles,
  requestData,
  validatePlan,
  streamModel,
  normalizeStep,
} from '../../engine.mjs'
import { policy, shell } from '../../frame-html.mjs'

const quota = {
  QuotaStatus: 'active',
  QuotaSet: [{ Status: 1, CycleUnit: 'lifetime', CycleCredits: 100, CycleUsed: 38 }],
}
test('额度只接受单个启用的明确计量周期', () => {
  assert.equal(parseQuota({ ...quota, QuotaSet: quota.QuotaSet.concat(quota.QuotaSet) }), null)
  assert.equal(parseQuota({ ...quota, QuotaStatus: 'disabled' }), null)
  assert.equal(parseQuota({ ...quota, QuotaSet: [{ ...quota.QuotaSet[0], CycleUnit: 'month' }] }), null)
  assert.deepEqual(parseQuota(quota), { total: 100, used: 38, remaining: 62 })
})
test('并行额度查询合并，过期后允许从降级状态恢复', async (t) => {
  let now = 100,
    calls = 0
  t.mock.method(Date, 'now', () => now)
  const read = quotaReader(async () => {
    if (++calls === 1) throw Error('timeout')
    return parseQuota(quota)
  })
  assert.deepEqual(await Promise.all([read(), read(), read()]), [null, null, null])
  now += 29999
  assert.equal(await read(), null)
  assert.equal(calls, 1)
  now++
  assert.equal((await read()).remaining, 62)
  assert.equal(calls, 2)
})
test('查询额度仅发送 API 标识，临时凭证通过请求头传递', async (t) => {
  const env = {
    ApiKeyId: 'unit',
    TENCENTCLOUD_SECRET_ID: 'fake',
    TENCENTCLOUD_SECRET_KEY: 'test-only',
    TENCENTCLOUD_SECURITY_TOKEN: 'tmp',
  }
  const transport = t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url, 'https://tokenhub.tencentcloudapi.com')
    assert.equal(opts.redirect, 'error')
    assert.equal(opts.headers['X-TC-Token'], 'tmp')
    assert.deepEqual(JSON.parse(opts.body), { ApiKeyId: 'unit', Platform: 'maas' })
    assert.match(opts.headers.Authorization, /Signature=[a-f0-9]{64}$/)
    return Response.json({ Response: quota })
  })
  assert.equal(await query({}), null)
  await assert.rejects(query({ ApiKeyId: 'unit' }), /credentials/)
  assert.equal((await query(env)).remaining, 62)
  assert.equal(transport.mock.callCount(), 1)
  transport.mock.mockImplementation(async () => Response.json({ Response: quota }, { status: 403 }))
  assert.equal(await query(env), null)
})
test('越权请求在规划前拒绝，平台能力不足时仅提出澄清', () => {
  assert.throws(() => guardInput('看下这台机器的IP是多少'))
  assert.equal(inspect('生成咖啡外卖小程序')[0].key, 'platform')
  assert.deepEqual(inspect('制作咖啡外卖 H5 页面'), [])
})
test('选区数据与系统提示词分离，续改仅引用已有文件', () => {
  const target = '选区 9,7,20,30 / BUTTON'
  const files = { 'App.tsx': 'code' }
  const [system, user] = requestData(
    '修改按钮',
    { header: { type: 'source' }, files, artifact: 'excluded' },
    target,
  )
  assert.equal(system.role, 'system')
  assert.ok(!system.content.includes(target))
  assert.deepEqual(JSON.parse(user.content), { prompt: '修改按钮', target, previous: files })
})
test('新建应用按场景补齐反馈，普通网页默认静音', () => {
  const [system] = requestData('做一个网页', null, null)
  for (const term of [
    '主要操作',
    '普通页面默认安静',
    '实际状态迁移',
    'AudioContext',
    '静音开关',
    'prefers-reduced-motion',
    '连续操作',
  ])
    assert.ok(system.content.includes(term), term)
})
test('计划只允许明确的验收条件，不采信虚构的交付结果', () => {
  assert.equal(validatePlan('计数器\n点按后计数增加\n@@check 增加|1\n@@App.tsx\ncode'), '点按后计数增加')
  assert.throws(() => validatePlan('标题\n已通过验收'))
  assert.throws(() => validatePlan('标题\n需求\n@@check 只有操作'))
  assert.deepEqual(normalizeStep(['保存', '出现“完成”'], '完成'), ['保存', '完成'])
})
test('虚拟文件归一化允许附件且拒绝路径越界和多个入口', () => {
  const names = generatedNames()
  assert.equal(names.resolve('src/App.js'), 'App.tsx')
  assert.equal(names.resolve('./src/App.js'), 'App.tsx')
  assert.equal(names.resolve('assets/App.css'), 'style.css')
  assert.equal(names.resolve('src/ui/label-item.tsx'), 'label_item.tsx')
  assert.equal(names.resolve('more/Label_item.tsx'), 'Label_item_2.tsx')
  for (const file of ['README.md', 'src/vite-env.d.ts', 'package.json', 'vite.config.ts', 'public/logo.svg'])
    assert.equal(names.resolve(file), null)
  for (const file of ['/app.tsx', '../lib.js', 'src/../lib.ts', 'C:/data.ts'])
    assert.throws(() => names.resolve(file), /路径不安全/)
  assert.throws(() => names.resolve('App.tsx'), /入口冲突/)
})
test('按总字符数和路径校验工程，不限制文件数量', () => {
  const files = { 'App.tsx': 'a'.repeat(44999), 'style.css': 'b' }
  assert.doesNotThrow(() => validateFiles(files))
  const modules = Object.fromEntries(
    Array.from({ length: 128 }, (_, i) => ['F' + i + '.ts', 'export const v' + i + '=1']),
  )
  assert.doesNotThrow(() =>
    validateFiles({ 'App.tsx': 'function App(){}', 'style.css': 'body{}', ...modules }),
  )
  assert.throws(() => validateFiles({ ...files, ...modules }), /工程文件错误/)
  for (const f of [
    {},
    { ...files, 'style.css': 'aa' },
    { ...files, '../extra.ts': '' },
    { ...files, 'bad.ts': false },
    { ...files, 'app.ts': '' },
    { ...files, 'UI.tsx': '', 'ui.ts': '' },
  ])
    assert.throws(() => validateFiles(f), /工程文件错误/)
})
test('多文件补丁按原始位置替换，输入对象不可变', () => {
  const files = Object.freeze({ 'App.tsx': 'left center right', 'ui.ts': 'old' })
  const raw = JSON.stringify([
    { old: 'left', new: 'longer text' },
    { old: 'right', new: 'x' },
    { file: 'ui.ts', old: 'old', new: 'new' },
  ])
  assert.deepEqual(
    patchFiles(files, raw).map((c) => c.code),
    ['longer text center x', 'new'],
  )
  assert.equal(files['ui.ts'], 'old')
})
for (const [name, patch] of Object.entries({
  未知文件: [{ file: 'other.ts', old: 'abc', new: 'xyz' }],
  位置不唯一: [{ old: 'a', new: 'x' }],
  范围重叠: [
    { old: 'abc', new: 'x' },
    { old: 'bc', new: 'y' },
  ],
  忽略类型检查: [{ old: 'abc', new: '// @ts-ignore' }],
  空补丁: [],
}))
  test('拒绝补丁 · ' + name, () =>
    assert.throws(() => patchFiles({ 'App.tsx': 'abc a' }, JSON.stringify(patch))),
  )
test('按整批最终内容检查。允许删除多余导入，禁止清空文件、净零替换和超长工程', () => {
  const files = Object.freeze({ 'App.tsx': 'import x\nrender()', 'logic.ts': 'old' })
  const partial = { old: 'import x\n', new: '' }
  const attempt = (items) => patchFiles(files, JSON.stringify(items))
  assert.equal(attempt([partial])[0].code, 'render()')
  for (const value of ['', '  \n\t']) {
    assert.throws(
      () => attempt([partial, { file: 'logic.ts', old: 'old', new: value }]),
      /logic.ts 修改后为空/,
    )
  }
  assert.throws(
    () =>
      attempt([
        { old: 'import x\n', new: 'import ' },
        { old: 'render()', new: 'x\nrender()' },
      ]),
    /没有实际变化/,
  )
  assert.throws(
    () =>
      patchFiles(
        { 'App.tsx': 'a', 'style.css': 's'.repeat(44999) },
        JSON.stringify([{ old: 'a', new: 'ab' }]),
      ),
    /45000/,
  )
  assert.equal(files['App.tsx'], 'import x\nrender()')
  assert.equal(files['logic.ts'], 'old')
})
test('允许一次补全原本为空的模块，禁止借空串随意插入或绕开空文件检查', () => {
  const files = { 'App.tsx': 'entry', 'ui.ts': '' }
  const fill = { file: 'ui.ts', old: '', new: 'export const text=1' }
  assert.equal(patchFiles(files, JSON.stringify([fill]))[0].code, fill.new)
  assert.throws(() => patchFiles(files, JSON.stringify([{ ...fill, file: 'App.tsx' }])), /缺少原文/)
  assert.throws(() => patchFiles(files, JSON.stringify([fill, fill])), /缺少原文/)
  assert.throws(() => patchFiles(files, JSON.stringify([{ old: 'entry', new: 'other' }])), /ui.ts 修改后为空/)
})
test('旧任务取回清空前整批快照，不混入同批次其他改动', () => {
  const log = [
    { role: '执行', file: 'App.tsx', code: 'original' },
    { role: '执行', file: 'style.css', code: 'body{}' },
    { role: '执行', file: 'ui.ts', code: 'module' },
    { role: '验证' },
    { role: '修复', file: 'App.tsx', code: 'without dependency' },
  ]
  assert.equal(beforeEmptyPatch(log), undefined)
  assert.deepEqual(beforeEmptyPatch([...log, { role: '修复', file: 'ui.ts', code: '  ' }]), {
    'App.tsx': 'original',
    'style.css': 'body{}',
    'ui.ts': 'module',
  })
})
test('沙箱页面禁止外部连接，动态脚本不允许提前闭合', () => {
  assert.match(policy, /connect-src 'none'/)
  assert.match(policy, /form-action 'none'/)
  const html = shell()
  assert.equal(html.match(/<\/script>/gi)?.length, 1)
  assert.ok(html.includes(policy))
})
const run = (delta) =>
  streamModel({
    model: 'fixture',
    apiKey: 'fake',
    url: 'https://unit.invalid',
    signal: new AbortController().signal,
    messages: [],
    delta,
  })
test('流式响应按字节拆分时保留中文与截断标记', async (t) => {
  const wire =
    'data: ' +
    JSON.stringify({
      choices: [{ delta: { content: '中文' }, finish_reason: 'length' }],
      usage: { prompt_tokens: 3, completion_tokens: 4 },
    }) +
    '\n\ndata: [DONE]\n'
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            for (const b of new TextEncoder().encode(wire)) controller.enqueue(Uint8Array.of(b))
            controller.close()
          },
        }),
      ),
  )
  let raw = ''
  assert.deepEqual(await run((part) => (raw += part)), {
    prompt_tokens: 3,
    completion_tokens: 4,
    truncated: true,
  })
  assert.equal(raw, '中文')
})
test('缺少结束标记或有效用量时不结算', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response('data: [DONE]\n'))
  await assert.rejects(
    run(() => {}),
    /回执不完整/,
  )
  mock.mock.mockImplementation(
    async () => new Response('data: {"usage":{"prompt_tokens":3,"completion_tokens":1}}\n'),
  )
  await assert.rejects(
    run(() => {}),
    /回执不完整/,
  )
})

test('续修保留验收结果中的分隔符并优先读取结构化路径', () => {
  const log = [{}, { role: '验证', text: 'TypeScript 编译 · 隔离浏览器检查 · 保存 → 作品 · 网络传播' }]
  assert.deepEqual(restoreCheck(log), ['保存', '作品 · 网络传播'])
  log[0].check = ['查看', '详情', 'heading']
  assert.deepEqual(restoreCheck(log), log[0].check)
})

import { parseActions, mayStartInForm } from '../../acceptance.mjs'
test('按键与滑动采用限定方向，拒绝任意快捷键与空参数', () => {
  const actions = parseActions('前往>按:向右>滑动：上>按键:ArrowDown')
  assert.deepEqual(
    actions.map((a) => a.kind),
    ['点击', '按键', '滑动', '按键'],
  )
  assert.deepEqual(
    actions.slice(1).map((a) => a.name),
    ['Right', 'Up', 'Down'],
  )
  for (const item of ['按:Ctrl+L', '滑动:', '按键:Enter', '按:任意']) assert.equal(parseActions(item), null)
})
test('选择和填写共享协议，末步须点击，不得忽略指定操作', () => {
  const check = ['新建表单>选择：类别＝示例>点击:保存', '已保存']
  assert.equal(parseActions(check[0])[1].value, '示例')
  for (const invalid of ['选择:类型=示例', '选择:名称>保存', '填写:=值>保存', '点击:', 'a>>b'])
    assert.equal(parseActions(invalid), null)
  assert.ok(mayStartInForm(check, '表单', {}))
  assert.ok(!mayStartInForm(check, '提供新建表单', {}))
  assert.ok(!mayStartInForm(check, '', { 'App.tsx': '<button>新建表单</button>' }))
  assert.ok(!mayStartInForm(['同意授权>填写:姓名=小陈>保存', '成功'], '', {}))
})
test('重复定位失败的旧任务仅恢复本轮同一路径的入口修复前快照', () => {
  const check = ['新建估算>填写:工时=1>保存', '成功']
  const status = '构建失败 · 未能操作 新建估算（第 1 步） · 可见控件 点击:保存'
  const log = [
    { text: '估算', check },
    { file: 'App.tsx', code: 'original' },
    { file: 'style.css', code: 'css' },
    { role: '验证', smoke: check },
    { role: '修复', text: status },
    { role: '修复', file: 'App.tsx', code: 'invalid' },
  ]
  assert.equal(beforeRepeatedEntry(log, status, check)['App.tsx'], 'original')
  assert.equal(beforeRepeatedEntry(log, status, ['新建估算>填写:工时=2>保存', '成功']), undefined)
  assert.equal(beforeRepeatedEntry(log, '其他故障', check), undefined)
})

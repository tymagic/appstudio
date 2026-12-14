import test from 'node:test'
import assert from 'node:assert/strict'
import { prepareTemplateSnapshot } from '../../template-snapshot.mjs'

const form = { title: '花店', prompt: '创建预约表单' }
test('模板副本逐层脱敏，保留业务数值并清除旧构建产物', () => {
  const source = JSON.stringify({ artifact: '旧包', rows: [{ phone: '13800138000', price: 42 }, null] })
  const result = prepareTemplateSnapshot({ title: 'test@example.org', prompt: '11010119990101123X' }, source)
  assert.equal(result.title, 'demo@example.invalid')
  assert.equal(result.prompt, '000000000000000000')
  assert.equal(result.masked, 3)
  assert.deepEqual(result.copy, { rows: [{ phone: '10000000000', price: 42 }, null] })
  assert.equal(JSON.parse(source).artifact, '旧包')
})
test('标题、提示词、源码键值中的疑似凭据均阻止公开', () => {
  const secret = 'sk-' + 'x'.repeat(16)
  for (const [request, body] of [
    [{ ...form, title: secret }, {}],
    [{ ...form, prompt: 'password=hello123' }, {}],
    [form, { [secret]: true }],
    [form, { files: { 'App.tsx': 'Bearer ' + secret } }],
  ])
    assert.throws(() => prepareTemplateSnapshot(request, JSON.stringify(body)), /疑似凭据/)
})
test('脱敏替换使提示词超过容量时明确拒绝', () => {
  assert.throws(
    () => prepareTemplateSnapshot({ ...form, prompt: '花'.repeat(1190) + 'a@b.cn' }, '{}'),
    /名称或提示词无效/,
  )
})

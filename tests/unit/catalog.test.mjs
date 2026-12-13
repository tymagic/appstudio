// 对照源码检查交付的模板快照，不用联网调用模型或覆盖图片。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cases, template, persist } from '../../h5.mjs'
import { desktop, pcTemplate } from '../../pc.mjs'
import { validateFiles } from '../../check.mjs'

const catalog = JSON.parse(readFileSync('dist/h5.json', 'utf8'))
const samples = [...desktop.map((row) => pcTemplate(row, persist)), ...cases.map((row) => template(row))]
test('模板标识唯一，内置目录与源码集合一致', () => {
  assert.ok(desktop.length > 0 && cases.length > 0)
  assert.equal(catalog.length, new Set(catalog.map((t) => t.id)).size)
  assert.deepEqual(catalog.map((t) => t.id).sort(), samples.map((t) => t.id).sort())
})
for (const sample of samples) {
  test(sample.id + ' 的提示词、源码、预览资源与验收步骤完整', () => {
    const saved = catalog.find((t) => t.id === sample.id)
    const app = JSON.parse(saved.source)
    assert.equal(saved.title, sample.title)
    assert.equal(saved.prompt, sample.prompt)
    assert.deepEqual(app.header, sample.header)
    assert.deepEqual(app.files, sample.files)
    validateFiles(app.files)
    assert.ok(sample.steps.length > 0)
    assert.ok(app.artifact.js.trim() && app.artifact.css.trim())
    assert.equal(saved.cover, '/assets/' + sample.id + '.jpg')
    assert.equal(readFileSync('.' + saved.cover).readUInt16BE(0), 0xffd8)
  })
}

// 同时核对中英文映射和 README。只有显式传入 --update 才允许重写错误码表。
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { parseQuota, quotaReader } from '../../quota.mjs'
const q = (used, total = '200000') =>
  parseQuota({
    QuotaStatus: 'active',
    QuotaSet: [{ CycleUnit: 'lifetime', Status: 1, CycleUsed: used, CycleCredits: total }],
  })
for (const v of [null, '0', undefined, '', 'NaN', '200001', '-1']) assert.equal(q(v), null)
assert.equal(q(10, 0), null)
assert.equal(q(200000).remaining, 0)
assert.equal(q('120').remaining, 199880)
assert.equal(
  await quotaReader(() => {
    throw Error('timeout')
  })(),
  null,
)
assert.equal(failure('自动修复补丁格式无效，已保留原版本').code, 'REPAIR_001')
assert.equal(failure('构建失败 · 未能操作 查看记录').code, 'BUILD_002')
assert.equal(failure('版本冲突，已保留当前版本').code, 'DATA_002')
import { catalog, failure } from '../../errors.mjs'
assert.equal(new Set(catalog.map((row) => row[0])).size, catalog.length)
for (const [msg, code] of [
  ['混元请求失败 429', 'MODEL_001'],
  ['当前网络今日已达 8 次，明日重置', 'RATE_002'],
  ['构建失败 TS2345', 'BUILD_001'],
  ['无权限', 'AUTH_001'],
  ['队列已满', 'QUEUE_001'],
  ['选区版本已变化', 'SCOPE_001'],
  ['unknown', 'SYS_001'],
]) {
  const zh = failure(msg, 'zh-CN'),
    en = failure(msg, 'en-US,en;q=0.9')
  assert.equal(zh.code, code)
  assert.equal(en.code, code)
  assert.notEqual(zh.message, en.message)
}
assert.equal(failure('当前会话已达 100 个项目，请继续修改已有项目').code, 'PROJECT_001')
assert.equal(failure('全站存储已达上限').code, 'DATA_001')
const marker = '<!-- error-table -->'
const doc = readFileSync('README.md', 'utf8')
const table = catalog.map(([code, , zh, en, where]) => [code, zh, en, where].join(' | ')).join('\n')
const updated =
  doc.split(marker)[0] + marker + '\n\n错误码 | 中文 | English | 排查位置\n---|---|---|---\n' + table + '\n'
if (process.argv.includes('--update')) writeFileSync('README.md', updated)
else assert.equal(doc, updated)
console.log('PASS localized errors and README', catalog.length)

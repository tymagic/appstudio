// HTTP 错误展示和常用 DOM 操作不持有工作台状态。
const $ = (s) => document.querySelector(s)
const money = (n) => (n ? '¥' + (n / 1e6).toFixed(5) : '¥0')
const describe = (d) => [d.code, d.message || d.error, d.problem].filter(Boolean).join(' · ')
async function api(op, b) {
  const r = await fetch(
    './api/' + op,
    b ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) } : {},
  )
  const d = await r.json()
  if (!r.ok) throw Object.assign(Error(describe(d)), { code: d.code })
  return d
}
function note(s) {
  if ($('#msg')) $('#msg').textContent = s
}
export { $, money, api, describe, note }

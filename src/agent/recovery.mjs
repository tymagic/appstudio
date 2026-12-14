import { parseActions, mayStartInForm } from '../../acceptance.mjs'
import { validActions } from './planning.mjs'
// 新任务直接使用结构化验收路径。旧日志仅移除固定前缀，保留标题内的分隔符。
export function restoreCheck(events) {
  if (events[0]?.check) return events[0].check
  const prefix = 'TypeScript 编译 · 隔离浏览器检查 · '
  const row = events.find((x) => x.role === '验证' && x.text.startsWith(prefix))
  if (!row) return null
  const line = row.text.slice(prefix.length)
  const at = line.indexOf(' → ')
  if (at < 1 || !line.slice(at + 3).trim()) throw Error('规划格式无效 · 旧版验收记录不完整')
  return [line.slice(0, at), line.slice(at + 3)]
}
// 旧引擎可能为同一个不存在的入口连续修改业务代码。续修只回到本次任务
// 首次遇到该入口错误时已能编译的文件，绝不跨版本或覆盖用户草稿。
export function beforeRepeatedEntry(events, status, check) {
  // 旧任务可能为同一个挂载错误反复改写无关业务文件。仅恢复当前任务首次同因失败的完整快照。
  const host =
    /^构建失败 · ((?:main|index|bootstrap|entry|client|root)\.tsx?) (未从 App\.tsx 引用|只允许静态导入工程内模块)/i.exec(
      status,
    )
  if (host) {
    const at = events.findIndex((e) => e.role === '修复' && e.text?.startsWith('构建失败 · ' + host[1] + ' '))
    if (at < 0 || !events.slice(at).some((e) => e.role === '修复' && e.file === host[1])) return
    const original = Object.fromEntries(
      events
        .slice(0, at)
        .filter((e) => e.file && typeof e.code === 'string')
        .map((e) => [e.file, e.code]),
    )
    if (
      original['App.tsx'] &&
      original['style.css'] &&
      /(?:['"]\.\/App['"]|createRoot|ReactDOM)/.test(original[host[1]] || '')
    )
      return original
    return
  }
  if (!check || !status.startsWith('构建失败 · 未能操作 ')) return
  const entry = parseActions(check[0])?.[0]?.name
  const marker = '构建失败 · 未能操作 ' + entry + '（第 1 步）'
  if (!entry || !status.startsWith(marker)) return
  const first = events.findIndex((e) => e.role === '修复' && e.text.startsWith(marker))
  if (first < 0 || !events.slice(first).some((e) => e.file && e.role === '修复')) return
  const prior = events.slice(0, first)
  const path = prior.findLast((e) => e.smoke || e.check)
  if (!path || JSON.stringify(path.smoke || path.check) !== JSON.stringify(check)) return
  const files = Object.fromEntries(
    prior.filter((e) => e.file && typeof e.code === 'string').map((e) => [e.file, e.code]),
  )
  if (files['App.tsx'] && files['style.css'] && mayStartInForm(check, events[0].text, files)) return files
}
// 仅供用户手动重试旧任务。回到损坏批次之前的整套文件，避免混用修复前后的依赖。
export function beforeEmptyPatch(events) {
  const files = {}
  let snapshot
  for (const e of events) {
    if (
      e.role === '验证' &&
      files['App.tsx'] &&
      files['style.css'] &&
      Object.values(files).every((code) => code.trim())
    )
      snapshot = { ...files }
    if (!e.file || typeof e.code !== 'string') continue
    if (e.role === '修复' && !e.code.trim() && snapshot) return snapshot
    files[e.file] = e.code
  }
}
export function normalizeStep(step, source) {
  if (step?.length !== 2 || !step.every((s) => typeof s === 'string' && s.trim()) || step[1].length > 80)
    return null
  const [action, result] = step
  const label = result
    .split(/[，,；。]/)
    .at(-1)
    .split(/显示为|显示|出现|变为/)
    .at(-1)
    .replace(/^[「“"']|[」”"']$/g, '')
    .trim()
  if (!label || !validActions(action) || (!source.includes(label) && label !== result)) return null
  return [action, label]
}
// A model-proposed navigation assertion must describe an actual new heading.
export function navigationCheck(step, files, prompt) {
  if (!step || step.length !== 2 || step[0].includes('>') || !prompt || prompt.includes(step[1])) return step
  const [action] = step
  const source = Object.values(files).join('\n')
  if (!/(管理|首页|中心|详情|列表|设置|记录|概览)$/.test(action)) return step
  const button = [
    ...source.matchAll(
      /<button\b[^<]*?onClick=\{\s*\(\s*\)\s*=>\s*setPage\(['"][\w-]+['"]\)\s*\}[^<]*?>\s*([^<]+)<\/button>/g,
    ),
  ]
  if (!button.some((m) => m[1].trim() === action) || !source.includes('<h1>' + action + '</h1>')) return step
  return [action, action, 'heading']
}

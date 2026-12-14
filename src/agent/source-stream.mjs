// 每个任务单独持有路径表、已推送片段和进度。只解析输出，不发起模型请求或执行工程。
import { generatedNames } from '../../project-contract.mjs'
import { parsePlan, validatePlan } from './planning.mjs'
export function createSourceStream({ event, emit, checkpoint, fallback }) {
  let plan = '',
    lastAt = 0
  const sent = {}
  let fault,
    announced = 0
  function announce(parsed, complete) {
    const { title, summary, step } = parsed
    event('规划', summary || '正在整理页面流程', {
      phase: 'planning',
      planTitle: title,
      planSummary: summary,
      planActions: step?.[0].split('>').map((x) => x.replace(/^((?:填写|选择)[:：][^=＝]+)[=＝].*$/, '$1')),
      planExpected: step?.[1],
      planIssue: undefined,
      planComplete: complete,
      ...(complete ? { generatedTitle: title } : {}),
    })
  }
  let writing
  const registry = generatedNames()
  let planHeader = ''
  function update(raw, final = false) {
    // 流可能刚好停在 Foo.ts 的 s 上。读到换行前不能把 Foo.tsx 判成第二个 Foo.ts。
    const markers = [...raw.matchAll(/^@@[ \t]*([^\s@]+\.[a-zA-Z0-9]+|\.[\w-]+)[ \t]*\r?$/gm)]
    const last = markers.at(-1)
    if (!final && last && last.index + last[0].length === raw.length) markers.pop()
    const start = markers[0]?.index ?? -1
    if (start < 0) {
      if (final) validatePlan(raw)
      // 仅在公开字段完整到达后更新，不发布原始流或半行内容。
      const header = raw.slice(0, raw.lastIndexOf('\n') + 1).trim()
      const count = header.split('\n').length
      if (header && count > announced && count <= 3) {
        announced = count
        try {
          const parsed = parsePlan(count === 1 ? header + '\n…' : header)
          if (count === 1) parsed.summary = ''
          announce(parsed, false)
        } catch (err) {
          if (!err.message.startsWith('规划格式无效')) throw err
        }
      }
      return
    }
    if (!plan && !fault) {
      try {
        planHeader = raw.slice(0, start)
        plan = parsePlan(planHeader, fallback)
      } catch (err) {
        if (!err.message.startsWith('规划格式无效')) throw err
        // 完整需求和源码已到达时，单独损坏的验收行不应触发模型重写或阻止编译。
        if (err.message.endsWith('验收路径或预期结果不完整')) {
          plan = parsePlan(planHeader.replace(/^[ \t]*@@check\b.*$/im, ''), fallback)
          plan.checkIssue = '验收步骤不完整，请在预览中检查主要操作'
        } else {
          fault = err.message
          event('规划', '待校正规划格式', { phase: 'planning', planIssue: fault })
        }
      }
      if (plan) announce(plan, true)
    }
    const clean = (v) =>
      v
        .trim()
        .replace(/^```(?:tsx|css|jsx)?\s*/, '')
        .replace(/\s*```$/, '')
        .trim()
    const files = {}
    const seen = new Map()
    for (const [i, m] of markers.entries()) {
      // 不支持的附件保留分隔作用，既不拼入源码也不打断模型流。
      const name = registry.resolve(m[1])
      if (!name) continue
      const body = raw.slice(m.index + m[0].length, markers[i + 1]?.index)
      const code = clean(final ? body : body.replace(/\n@@[^\n]*$/, ''))
      // 忽略清单、重播和中断后重新输出的前缀。不同片段保序保留，交给编译器和修复流程。
      if (!code || /^(?:\.\.\.|…)$/.test(code)) continue
      if (!seen.has(name)) seen.set(name, new Set())
      const blocks = seen.get(name)
      if (blocks.has(code)) continue
      blocks.add(code)
      const old = files[name]
      if (!old || code.startsWith(old)) files[name] = code
      else if (!old.startsWith(code)) {
        const indent = body.match(/^\s*\n([ \t]*)\S/)?.[1] || ''
        files[name] = old + '\n' + indent + code
      }
    }
    if (!final) checkpoint(raw, files)
    // 文件边界不参与增量节流。跨文件时先刷出上个文件的尾部，再通知当前写入目标。
    const current = registry.resolve(markers.at(-1)[1])
    if (!final && current === writing && Date.now() - lastAt < 165) return
    lastAt = Date.now()
    const order = Object.keys(files).filter((name) => name !== current)
    if (Object.hasOwn(files, current)) order.push(current)
    for (const file of order) {
      const code = files[file]
      if (!final && code && sent[file] !== code) {
        if (sent[file] === undefined || (file === current && writing !== file)) {
          writing = file
          event('执行', '正在编写 ' + file, { phase: 'coding', writing: file })
        }
        const append = sent[file] !== undefined && code.startsWith(sent[file])
        emit({
          partial: true,
          file,
          append,
          code: append ? code.slice(sent[file].length) : code,
          role: '执行',
        })
        sent[file] = code
      }
    }
    if (!final && writing && current !== writing) {
      event('执行', '已写入 ' + writing, { phase: 'written', writing })
      writing = undefined
    }
    return files
  }
  return {
    update,
    announce,
    registry,
    get planning() {
      return { plan, planHeader, fault }
    },
  }
}

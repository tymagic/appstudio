import { MAX_REPAIRS } from '../../agents.mjs'
import { validateChanges, buildForDelivery } from '../../check.mjs'
import { projectRules } from '../../project-contract.mjs'
import { rolePrompts } from './planning.mjs'
// 先在原始文件上校验整批补丁，所有定位成功后才让调用方替换候选文件。
export function patchFiles(files, response) {
  let changes
  try {
    changes = JSON.parse(
      response
        .trim()
        .replace(/^\x60\x60\x60(?:json)?\s*/, '')
        .replace(/\s*\x60\x60\x60$/, ''),
    )
  } catch {}
  if (changes && typeof changes === 'object' && !Array.isArray(changes)) {
    if (Object.keys(changes).length === 1) changes = changes.changes ?? changes.patches
    else if (typeof changes.old === 'string' && typeof changes.new === 'string') changes = [changes]
  }
  if (!Array.isArray(changes) || !changes.length || changes.length > 12)
    throw Error('自动修复补丁格式无效，已保留原版本')
  const groups = new Map()
  for (const c of changes) {
    const name = c?.file ?? 'App.tsx'
    if (typeof name !== 'string' || !Object.hasOwn(files, name))
      throw Error('无效的修复补丁 · 只能修改已有文件')
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name).push(c)
  }
  return validateChanges(
    files,
    [...groups].map(([file, items]) => ({
      file,
      before: files[file],
      code: patchSource(files[file], items, file),
    })),
  )
}
// 按原文位置从后往前替换。新文本长度不会改变尚未处理的索引。
function patchSource(source, changes, file) {
  const edits = changes
    .map((c) => {
      const reason = '无效的修复补丁 · ' + file
      // 旧工程或首轮输出若已有空模块，空串仅在该文件中存在唯一的插入位置。
      const fillEmpty = source === '' && changes.length === 1 && c.old === ''
      if (typeof c?.old !== 'string' || (!c.old && !fillEmpty) || typeof c.new !== 'string')
        throw Error(reason + ' 缺少原文或替换文本')
      if (c.old === c.new) throw Error(reason + ' 原文和替换文本相同')
      if (c.new.length > 3200 || c.old.length > 3200) throw Error(reason + ' 单处修改超过 3200 字符')
      if (/@ts-|as\s+any\b|:\s*any\b|as\s+unknown\b/.test(c.new)) throw Error(reason + ' 禁止绕过类型检查')
      const start = source.indexOf(c.old)
      if (start < 0 || source.lastIndexOf(c.old) !== start) throw Error('修复位置不唯一，已保留原版本')
      return { start, end: start + c.old.length, text: c.new }
    })
    .sort((a, b) => b.start - a.start)
  let limit = source.length
  for (const e of edits) {
    if (e.end > limit) throw Error('修复范围重叠')
    source = source.slice(0, e.start) + e.text + source.slice(e.end)
    limit = e.start
  }
  return source
}
// 验收条件独立于修复输出。候选补丁只在副本上复验，失败时保持首个可运行版本。
async function reviewInputs({ artifact, files, inputs, smoke, call, signal, event, round, allowRepair }) {
  const results = artifact.inputResults || []
  const problems = results.filter((r) => !r.changed).map((r) => r.kind + '无响应')
  if (artifact.actionFailure) problems.push(artifact.actionFailure)
  delete artifact.actionFailure
  delete artifact.inputResults
  for (const r of results) event('验证', r.kind + (r.changed ? '已改变交互区域' : '未观察到交互区域变化'))
  if (!problems.length || !allowRepair || round > MAX_REPAIRS) return artifact
  // 只为可重现的输入缺陷消耗一次共享修复预算，不为缺按钮、文案差异或随机终局盲目重试。
  const locked = [...new Set([...inputs, ...results.map((r) => r.kind)])]
  event('修复', problems.join('、') + '，在副本中修复并复验原有操作')
  let raw = ''
  try {
    await call(
      [
        { role: 'system', content: projectRules + '\n' + rolePrompts.repair },
        {
          role: 'user',
          content: JSON.stringify({
            diagnostic: problems.join('、'),
            requiredInputs: locked,
            check: smoke,
            files,
            feedback:
              '保留用户看得见的操作说明、交互区域和已有功能。只修复无响应的输入，所有方式共用同一业务逻辑。',
          }),
        },
      ],
      round,
      (delta) => {
        raw += delta
      },
    )
    signal.throwIfAborted()
    const candidate = { ...files }
    const changes = patchFiles(files, raw)
    for (const { file, code } of changes) candidate[file] = code
    event('验证', '在隔离浏览器重新执行原路径与全部输入方式')
    const checked = await buildForDelivery(candidate, smoke, undefined, { autoRepair: false, inputs: locked })
    if (
      checked.interactionWarning ||
      locked.some((kind) => !checked.inputResults?.some((r) => r.kind === kind && r.changed))
    )
      throw Error('复验未通过')
    signal.throwIfAborted()
    delete checked.inputResults
    for (const change of changes) {
      files[change.file] = change.code
      event('修复', '交互复验通过，应用 ' + change.file, change)
    }
    return checked
  } catch (error) {
    signal.throwIfAborted()
    event(
      '验证',
      '交互修复未通过，保留可运行版本 · ' +
        (error.message.startsWith('构建失败') ? '候选构建失败' : '未通过补丁或交互检查'),
    )
    return artifact
  }
}

export { reviewInputs }

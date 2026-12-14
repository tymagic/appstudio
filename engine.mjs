// 模型只提供候选源码、验收步骤和补丁。构建与运行检查阻断交付，交互偏差单独提示。
import { MAX_REPAIRS } from './agents.mjs'
import { parseActions, mayStartInForm } from './acceptance.mjs'
import { buildForDelivery, validateChanges, inspectGenerated } from './check.mjs'
import { MAX_SOURCE_LENGTH, projectRules } from './project-contract.mjs'
const hostFile =
  /^(?:(?:tsconfig|package)(?:\.[\w-]+)?\.json|(?:vite|webpack|eslint|postcss|tailwind)\.config\.[cm]?[jt]s|index\.html|vite-env\.d\.ts)$/i
import { createSourceStream } from './src/agent/source-stream.mjs'
import { rolePrompts, recoverPlan, selectedLabel } from './src/agent/planning.mjs'
import { normalizeStep, navigationCheck } from './src/agent/recovery.mjs'
import { patchFiles, reviewInputs } from './src/agent/patches.mjs'
// 兼容工作台和独立运行时使用的公共入口。
export { rolePrompts, sourceApp, requestData, validatePlan } from './src/agent/planning.mjs'
export {
  restoreCheck,
  beforeRepeatedEntry,
  beforeEmptyPatch,
  normalizeStep,
  navigationCheck,
} from './src/agent/recovery.mjs'
export { patchFiles }
export { streamModel } from './src/agent/model-stream.mjs'
export async function engineer({
  input,
  base,
  resume,
  prefix = '',
  checkpoint = () => {},
  call,
  event,
  emit,
  signal,
}) {
  let previous = base?.files || {}
  let raw = prefix,
    repairs = 0
  const stream = createSourceStream({ event, emit, checkpoint, fallback: base?.header?.title || '网页应用' })
  const { announce, registry } = stream
  const operation = !resume && input?.[1] && JSON.parse(input[1].content)
  let edited
  if (operation?.rename || operation?.localized) {
    event('执行', operation.rename ? '正在修改选区名称' : '正在生成选区增量修改', { phase: 'coding' })
    await call(input, 0, (delta) => {
      raw += delta
      checkpoint(raw)
    })
    signal.throwIfAborted()
    edited = { ...previous }
    if (operation.rename) {
      const spot = selectedLabel(operation.prompt, previous, operation.target)
      let value
      try {
        value = JSON.parse(
          raw
            .trim()
            .replace(/^```(?:json)?\s*/, '')
            .replace(/\s*```$/, ''),
        ).text?.trim()
      } catch {}
      if (
        !spot ||
        typeof value !== 'string' ||
        !value ||
        value === spot.label ||
        value.length > 120 ||
        /[<>{}\r\n]/.test(value)
      )
        throw Error('选区名称无效，请重新指定名称')
      const source = previous[spot.file]
      edited[spot.file] = source.slice(0, spot.start) + value + source.slice(spot.start + spot.label.length)
      validateChanges(previous, [{ file: spot.file, code: edited[spot.file] }])
    } else {
      for (const change of patchFiles(previous, raw)) edited[change.file] = change.code
    }
  }
  if (prefix && !edited) stream.update(raw)
  if (!resume && !edited)
    await call(input, 0, (delta) => {
      raw += delta
      if (raw.length > MAX_SOURCE_LENGTH) throw Error('生成文件过大')
      checkpoint(raw)
      stream.update(raw)
    })
  signal.throwIfAborted()
  const files = resume ? { ...resume.files } : (edited ?? stream.update(raw, true))
  const { planHeader, fault } = stream.planning
  let plan = edited ? { title: base.header.title } : stream.planning.plan
  if (!files?.['App.tsx'] || !files['style.css']) throw Error('未返回完整文件')
  // 旧解析器可能将 @@index.html 等后续段落拼入前一文件。只处理失败副本的独占标记行。
  if (resume) {
    for (const [name, body] of Object.entries(files)) {
      const boundary = [...body.matchAll(/^@@([\w.-]+)[ \t]*\r?$/gm)].find((m) => hostFile.test(m[1]))
      if (boundary) {
        files[name] = body.slice(0, boundary.index).trimEnd()
        event('修复', '已从 ' + name + ' 分离旧任务附带的宿主配置')
      }
    }
  }
  // 在写入可修复快照前统一入口。旧失败记录与续写候选也走同一检查。
  const paths = [...registry.paths].filter(([, name]) => Object.hasOwn(files, name))
  const adjusted = paths.filter(([path, name]) => path !== name)
  if (registry.ignored.size || adjusted.length) {
    event(
      '执行',
      '已整理 ' + adjusted.length + ' 个文件路径，隔离 ' + registry.ignored.size + ' 个非源码附件',
      { silent: true, ignored: [...registry.ignored].slice(0, 12), adjusted: adjusted.slice(0, 12) },
    )
  }
  if (Object.keys(files).length > 2 || adjusted.length) {
    event('验证', '预检工程入口、文件边界和模块依赖')
    const detached = await inspectGenerated(files, paths)
    signal.throwIfAborted()
    for (const name of detached) {
      delete files[name]
      event('修复', '已排除未使用的重复挂载入口 ' + name + '，由工作台挂载 App.tsx')
    }
  }
  for (const [file, code] of Object.entries(files))
    event(resume ? '修复' : '执行', resume ? '恢复 ' + file : file, {
      file,
      code,
      before: previous[file] || '',
    })
  if (resume?.planRecovery) {
    // 旧任务没有保存验收行。只发送可见控件和文案线索，禁止默认降级为点击首按钮。
    const evidence = Object.entries(files)
      .filter(([name]) => name.endsWith('.ts') || name.endsWith('.tsx'))
      .flatMap(([, code]) =>
        code
          .split('\n')
          .filter((line) => /label|fieldKey|option|<button|成功|已保存|必填|setNotice|<input/i.test(line))
          .map((line) => line.trim().slice(0, 220)),
      )
      .join('\n')
      .slice(0, 9000)
    const fixed = await recoverPlan(
      resume.planRecovery,
      resume.diagnostic,
      call,
      event,
      signal,
      resume.prompt,
      evidence || '未识别到控件',
    )
    plan = fixed.parsed
    repairs = fixed.round
    announce(plan, true)
  }
  if (fault) {
    const fixed = await recoverPlan(
      planHeader,
      fault,
      call,
      event,
      signal,
      JSON.parse(input?.at(-1)?.content || '{}').prompt,
    )
    plan = fixed.parsed
    repairs = fixed.round
    announce(plan, true)
  }
  // 提示文案无法简化时仍按原文执行检查，不静默跳过。
  const proposed = resume?.smoke ?? normalizeStep(plan?.step, Object.values(files).join('\n')) ?? plan?.step
  const prompt = resume?.prompt || JSON.parse(input?.at(-1)?.content || '{}').prompt
  let smoke = navigationCheck(proposed, files, prompt)
  if (smoke !== proposed) event('验证', '纯导航操作，检查点击后新出现的页面标题「' + smoke[0] + '」')
  // 固定方向序列不能预测随机终局。用户指定的目标仍按原文检查。
  if (
    smoke &&
    !resume &&
    !prompt?.includes(smoke[1]) &&
    /^(游戏结束|获胜|胜利|挑战成功|挑战失败|通关)$/.test(smoke[1]) &&
    parseActions(smoke[0])?.some((a) => ['按键', '滑动'].includes(a.kind)) &&
    Object.values(files).some((code) => /\bMath\.random\s*\(/.test(code)) &&
    Object.values(files).some((code) => /data-interactive|role\s*=\s*['"]grid['"]/.test(code))
  ) {
    event('验证', '随机流程无法用固定方向序列保证「' + smoke[1] + '」，本轮仅验证区域变化，未覆盖终局')
    smoke = [smoke[0], '区域变化']
  }
  // 首轮规划先给出验收目标，再结合用户明确要求推导需要独立验证的操作方式。
  const specification = [prompt, plan?.summary, smoke?.[0]].filter(Boolean).join('\n')
  const inputs = []
  if (/方向键|箭头键|按键?[:：](?:向|Arrow)/.test(specification)) inputs.push('按键')
  if (/滑动[:：]|(?:左右|上下|四向|手指|触屏|触摸)滑动|滑动(?:切换|移动|操作)|滑屏/.test(specification))
    inputs.push('滑动')
  if (inputs.length) event('验证', '独立检查输入方式 · ' + inputs.join('、'))
  let feedback = resume?.diagnostic?.slice(0, 250)
  let unchangedFailure
  const rejected = new Set()
  const graphFailures = new Map()
  for (let round = repairs; round <= MAX_REPAIRS; round++) {
    signal.throwIfAborted()
    if (!unchangedFailure)
      event(
        '验证',
        'TypeScript 编译 · 隔离浏览器检查' + (smoke ? ' · ' + smoke.slice(0, 2).join(' → ') : ''),
        smoke ? { smoke } : {},
      )
    try {
      // 无效补丁未修改源码，复用诊断，避免空转编译。
      if (unchangedFailure) {
        const previousError = unchangedFailure
        unchangedFailure = undefined
        throw previousError
      }
      const browserCheck = mayStartInForm(smoke, prompt, files) ? [...smoke, 'form-entry'] : smoke
      let artifact = await buildForDelivery(
        files,
        browserCheck,
        (change) => {
          signal.throwIfAborted()
          files[change.file] = change.code
          if (change.fixKind.includes('有界数组迭代')) {
            event('执行', '本地规范化 ' + change.file, { ...change, silent: true })
            return
          }
          event('修复', '本地修正 ' + change.file + ' 的 ' + change.fixKind + '，无需调用模型', change)
          event('验证', '重新编译并复验交互')
        },
        { inputs },
      )
      artifact = await reviewInputs({
        artifact,
        files,
        inputs,
        smoke: browserCheck,
        call,
        signal,
        event,
        round: round + 1,
        allowRepair: !edited && !artifact.corrected && !plan?.checkIssue,
      })
      // 详细诊断只进入私有任务日志。预览、发布及后续模型请求不携带页面控件信息。
      const warning = artifact.interactionWarning || plan?.checkIssue
      delete artifact.interactionWarning
      if (warning) event('验证', '交互待确认 · ' + warning, { review: true })
      if (!warning && artifact.executedPath) {
        const check = [artifact.executedPath, smoke[1]]
        event('验证', '已按首屏实际表单完成验收，保留原成功条件 · ' + check.join(' → '), { check })
      }
      delete artifact.executedPath
      if (!warning && artifact.completedTitle) event('验证', '使用已选示例补填必填标题，提交后已验证新增结果')
      delete artifact.completedTitle
      delete artifact.correctedFiles
      signal.throwIfAborted()
      if (artifact.corrected) {
        const before = files['App.tsx']
        files['App.tsx'] = artifact.corrected
        delete artifact.corrected
        event('修复', '已统一校验函数返回类型并通过编译', { file: 'App.tsx', before, code: files['App.tsx'] })
      }
      const title = resume?.title || plan?.title || '我的应用'
      return {
        header: { type: 'source', title, color: '#175d4e' },
        files,
        artifact,
        ...(warning ? { interactionPending: true } : {}),
      }
    } catch (e) {
      signal.throwIfAborted()
      const last = e.message
      if (round === MAX_REPAIRS || !last.startsWith('构建失败')) throw e
      // 同一结构性错误反复出现时，不让格式不同但无效的补丁耗尽全部预算。
      if (/未从 App\.tsx 引用|只允许静态导入工程内模块|存在循环引用/.test(last)) {
        const count = (graphFailures.get(last) || 0) + 1
        graphFailures.set(last, count)
        if (count > 2) throw Error(last + ' · 两次修复仍未解决同一依赖问题，已停止重复调用')
      }
      const before = files['App.tsx']
      event('修复', last.slice(0, 180) + ' · 分析失败源码并定位修改')
      const messages = [
        { role: 'system', content: projectRules + '\n' + rolePrompts.repair },
        {
          role: 'user',
          content: JSON.stringify({
            diagnostic: last,
            feedback,
            ...(Object.keys(files).length > 2 ? { files } : { source: before }),
            check: smoke,
          }),
        },
      ]
      let patch = ''
      await call(messages, round + 1, (t) => {
        patch += t
      })
      signal.throwIfAborted()
      let changes
      try {
        changes = patchFiles(files, patch)
      } catch (err) {
        // 仅同一份源码上的重复无效响应才停止，保留首要诊断和最后一次拒绝原因。
        let signature = patch.trim()
        try {
          signature = JSON.stringify(JSON.parse(signature))
        } catch {}
        const repeated = rejected.has(signature)
        event('修复', err.message + (repeated ? '，同一补丁重复被拒绝，已停止重试' : '，保留原文件'))
        if (repeated || round === MAX_REPAIRS - 1)
          throw Error(
            last.slice(0, 240) + ' · 最后补丁被拒绝 · ' + err.message + (repeated ? '（重复返回）' : ''),
          )
        rejected.add(signature)
        feedback =
          err.message +
          '。请换一种修复方式。必须指明现有文件名，old 为该文件内精确且唯一的子串，new 为不同的替换值。禁止清空文件。'
        unchangedFailure = e
        continue
      }
      rejected.clear()
      feedback = '上一次修复涉及 ' + changes.map((c) => c.file).join(', ') + '。请依据最新诊断重新定位。'
      for (const change of changes) {
        files[change.file] = change.code
        event('修复', '已修复 ' + change.file + '，重新编译验证', change)
      }
    }
  }
}

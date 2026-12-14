import { el, btn } from '../../runtime.js'
import { MODEL_LABEL, REVIEW_STATUS } from '../../agents.mjs'
const expanded = new Map()
// 按任务保留用户展开状态，进度刷新时不自动打开。
function renderPlan(row, ev, r) {
  const key = 'plan:' + r.trace
  const active = !ev.planComplete && r.status === '进行中'
  const label = ev.planComplete
    ? '方案已生成'
    : !active
      ? '规划已中断'
      : ev.planIssue
        ? '待校正规划格式'
        : '正在制定实现方案'
  const toggle = el(row, 'button', '规划 · ' + MODEL_LABEL + ' · ' + label, null, 'planToggle')
  toggle.classList.toggle('working', active)
  const body = el(row, 'div', undefined, null, 'planBody')
  body.id = 'plan-' + r.trace
  toggle.setAttribute('aria-controls', body.id)
  const show = (open) => {
    body.hidden = !open
    toggle.setAttribute('aria-expanded', String(open))
  }
  show(expanded.get(key) ?? false)
  toggle.onclick = () => {
    expanded.set(key, body.hidden)
    show(body.hidden)
  }
  if (ev.planTitle) el(body, 'strong', ev.planTitle)
  if (ev.planSummary) el(body, 'div', ev.planSummary)
  if (ev.planActions) {
    el(body, 'small', '验收步骤')
    const list = el(body, 'ol')
    for (const action of ev.planActions) el(list, 'li', action)
    el(body, 'div', '预期显示「' + ev.planExpected + '」')
  }
  if (active)
    el(
      body,
      'small',
      ev.planIssue ||
        (!ev.planTitle ? '等待模型返回方案…' : !ev.planSummary ? '正在整理页面流程…' : '正在核对验收步骤…'),
    )
}
export function historyRun(chat, r, openFile) {
  const log = JSON.parse(r.log)
  const writes = new Map(log.filter((e) => e.writing).map((e) => [e.writing, e]))
  // 旧任务只有开始事件。按后续文件和任务终态还原状态，保留真实源码事件用于差异与恢复。
  const events = log.filter(
    (e) =>
      !e.silent &&
      (!e.writing || writes.get(e.writing) === e) &&
      !(e.role === '执行' && e.file && writes.has(e.file)) &&
      (!r.failure || !/^已用 [0-9]+ Tokens$/.test(e.text)),
  )
  const user = events[0]
  if (user) el(chat, 'div', user.text, null, 'bubble')
  const steps = el(chat, 'details', undefined, null, 'timeline')
  const busy = r.status === '进行中'
  steps.classList.add(
    busy
      ? 'busy'
      : r.status === REVIEW_STATUS
        ? 'review'
        : r.status === '验证通过'
          ? 'passed'
          : r.status === '已停止'
            ? 'stopped'
            : 'failed',
  )
  steps.open = expanded.get(r.trace) ?? busy
  steps.addEventListener('click', (e) => {
    if (e.target.closest('summary')) expanded.set(r.trace, !steps.open)
  })
  const labels = { 初始化: '系统', 规划: '产品经理', 执行: '工程师', 验证: '测试工程师', 修复: '工程师' }
  const last = events.at(-1)
  const phase =
    last?.phase === 'coding' && last.writing
      ? '正在编写 ' + last.writing + '…'
      : { 初始化: '初始化中…', 规划: '规划中…', 执行: '执行中…', 验证: '验证中…', 修复: '修复中…' }[
          last?.role
        ] || '正在处理…'
  el(
    steps,
    'summary',
    (busy
      ? phase
      : r.status === REVIEW_STATUS
        ? '已生成 · 请确认交互'
        : r.status === '验证通过'
          ? '处理完成'
          : r.status === '已停止'
            ? '已停止'
            : '处理遇到问题') +
      ' · ' +
      Math.max(0, events.length - 1) +
      ' 步',
  )
  for (const ev of events.slice(1)) {
    const row = el(steps, 'div', undefined, null, 'event')
    el(row, 'b', labels[ev.role] || '团队协调')
    if (ev.at) el(row, 'small', ' · ' + new Date(ev.at).toLocaleTimeString('zh-CN'))
    if (ev.phase === 'planning') renderPlan(row, ev, r)
    else if (ev.writing || ev.file?.includes('.')) {
      const name = ev.writing || ev.file
      const active = ev === log.at(-1) && ev.phase === 'coding' && busy
      const interrupted = ev === log.at(-1) && ev.phase === 'coding' && !busy
      const status = active ? '正在编写' : interrupted ? '写入中断' : '已写入'
      const link = btn(
        row,
        ev.role === '修复' ? ev.text : status + ' ' + name,
        () => openFile(name, active),
        'fileJump' + (active ? ' writing' : interrupted ? ' interrupted' : ''),
      )
      link.title = '打开 ' + name
      link.dataset.file = name
    } else el(row, 'div', ev.role + ' · ' + ev.text)
  }
}

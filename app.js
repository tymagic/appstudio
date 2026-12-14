// 工作台只消费服务端确认的任务与版本状态。编辑中的草稿独立保存，不能被进度推送覆盖。
import { el, btn, render } from './runtime.js'
import { MAX_REPAIRS, names, encode, delivered, REVIEW_STATUS, MODEL_LABEL } from './agents.mjs'
const main = document.querySelector('main'),
  $ = (s) => document.querySelector(s)
const money = (n) => (n ? '¥' + (n / 1e6).toFixed(5) : '¥0')
let seed = null,
  state,
  target,
  selected,
  content = {},
  timer,
  seq = 0,
  draftTimer,
  saveChain = Promise.resolve(),
  dirty = false,
  seen = '',
  follow = true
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
function logo(p) {
  const a = el(p, 'a', undefined, null, 'brand')
  a.href = './'
  a.innerHTML =
    '<svg viewBox="0 0 40 40" width="35" height="35"><path d="M20 12V4" stroke="#26231b" stroke-width="2"/><circle cx="20" cy="4" r="3" fill="#ffb101"/><rect x="2" y="10" width="36" height="26" rx="10" fill="#ffd34e" stroke="#e4a71f"/><rect x="7" y="16" width="26" height="13" rx="6" fill="#282823"/><path d="M14 21v3m12-3v3" stroke="white" stroke-width="3" stroke-linecap="round"/></svg> App Studio'
}
function header() {
  if (!$('.demoExpiry') && Date.now() < Date.parse('2026-12-16T23:39:33+08:00')) {
    const footer = el(document.body, 'footer', '出于成本考虑，', null, 'demoExpiry')
    el(footer, 'strong', '服务器仍将于 2026 年 12 月 16 日 23:39 自动销毁')
    footer.append('（北京时间）。请提前备份项目。')
  }
  main.replaceChildren()
  const bar = el(main, 'header')
  logo(bar)
  return bar
}
function note(s) {
  if ($('#msg')) $('#msg').textContent = s
}
let meterTimer,
  quotaTicket = 0
function paintQuota(q) {
  const host = $('#quota')
  if (!host) return
  host.replaceChildren()
  const top = el(host, 'div')
  el(top, 'b', MODEL_LABEL)
  if (
    !q ||
    ![q.remaining, q.used, q.total].every(Number.isSafeInteger) ||
    q.used <= 0 ||
    q.remaining < 0 ||
    q.remaining + q.used !== q.total
  )
    return
  el(top, 'span', '剩余 ' + q.remaining.toLocaleString('zh-CN') + ' Tokens')
  const bar = el(host, 'progress')
  bar.max = q.total
  bar.value = q.remaining
  bar.setAttribute('aria-label', 'DeepSeek剩余 Tokens')
  bar.title = '已用 ' + q.used.toLocaleString('zh-CN') + ' / ' + q.total.toLocaleString('zh-CN') + ' Tokens'
}
async function refreshQuota() {
  if (!hy) return
  const ticket = ++quotaTicket
  try {
    const d = await api('quota', {})
    if (ticket === quotaTicket) paintQuota(d.quota)
  } catch {
    if (ticket === quotaTicket) paintQuota(null)
  }
}
function tokenHint(label, e) {
  const fmt = (v) => v.toLocaleString('zh-CN')
  const line = el(
    label,
    'span',
    '预计 ' + fmt(e.inputLow + e.outputLow) + '–' + fmt(e.inputHigh + e.outputHigh) + ' Tokens',
    null,
    'tokens',
  )
  const help = el(line, 'button', '?', null, 'tokenHelp')
  help.type = 'button'
  help.setAttribute('aria-label', '查看 Token 估算依据')
  const tip = el(line, 'span', undefined, null, 'tokenTip')
  tip.id = 'tokenTip'
  tip.setAttribute('role', 'tooltip')
  tip.hidden = true
  help.setAttribute('aria-describedby', tip.id)
  el(tip, 'b', '首轮生成估算')
  el(
    tip,
    'span',
    '输入约 ' +
      fmt(e.inputLow) +
      '–' +
      fmt(e.inputHigh) +
      ' Tokens。需求、系统提示、选区和已有源码合计约 ' +
      fmt(e.bytesIn) +
      ' 字节（含 1,024 字节预留），按每 Token 约 1–4 字节粗估。',
  )
  el(
    tip,
    'span',
    '输出按 ' +
      fmt(e.outputLow) +
      '–' +
      fmt(e.outputHigh) +
      ' Tokens 估算。首轮区间不含自动修复，预估费用上限另计最多 ' +
      e.repairs +
      ' 次修复。实际用量以模型回执为准。',
  )
  function show() {
    tip.hidden = false
    const r = help.getBoundingClientRect()
    tip.style.left = Math.max(10, Math.min(innerWidth - tip.offsetWidth - 10, r.left - 28)) + 'px'
    tip.style.top =
      Math.max(
        8,
        r.top > tip.offsetHeight + 14
          ? r.top - tip.offsetHeight - 8
          : Math.min(innerHeight - tip.offsetHeight - 8, r.bottom + 8),
      ) + 'px'
  }
  help.onpointerenter = show
  help.onfocus = show
  help.onclick = show
  help.onpointerleave = () => {
    if (document.activeElement !== help) tip.hidden = true
  }
  help.onblur = () => (tip.hidden = true)
  help.onkeydown = (ev) => {
    if (ev.key === 'Escape') {
      ev.stopPropagation()
      tip.hidden = true
      help.blur()
    }
  }
}
async function inspiration(input) {
  try {
    const { items } = await api('ideas', {})
    if (!items?.length || !input.isConnected) return
    let i = Math.floor(Math.random() * items.length)
    const bar = el(input.parentElement, 'div', undefined, null, 'ideaBar')
    input.after(bar)
    const update = () => {
      bar.hidden = !!input.value || !!seed
      if (!bar.hidden) input.placeholder = '例如，' + items[i]
    }
    btn(bar, '使用示例', () => {
      if (input.value || seed) return
      input.value = items[i]
      input.dispatchEvent(new Event('input'))
      input.focus()
    })
    btn(bar, '换一个', () => {
      i = (i + 1) % items.length
      update()
    })
    input.addEventListener('input', update)
    update()
  } catch {}
}
function composer(p, compact) {
  const form = el(p, 'div', undefined, null, 'composer'),
    selection = el(form, 'div')
  selection.id = 'target'
  const input = el(form, 'textarea')
  input.id = 'prompt'
  input.maxLength = 1200
  input.placeholder = compact ? '描述下一步修改…' : '描述你想创建的网页应用…'
  if (!compact && hy) inspiration(input)
  const bottom = el(form, 'nav')
  const idle = () => (hy ? '' : 'DeepSeek未配置')
  if (hy) {
    el(bottom, 'div').id = 'quota'
    paintQuota(null)
    refreshQuota()
    clearInterval(meterTimer)
    meterTimer = setInterval(() => {
      if (!document.hidden) refreshQuota()
    }, 30000)
  }
  const label = el(bottom, 'small', idle())
  label.id = 'msg'
  const submit = btn(bottom, compact ? '发送 ↑' : '开始创建  ↑', null, 'primary')
  submit.id = 'send'
  let sending = false
  submit.onclick = async () => {
    if (sending) return
    sending = true
    submit.disabled = true
    try {
      await send()
    } catch (err) {
      label.textContent = err.message
    } finally {
      sending = false
      submit.disabled = label.classList.contains('refusal')
    }
  }
  let q
  async function estimate() {
    const v = ++seq
    q = null
    submit.disabled = sending
    label.classList.remove('refusal')
    if (!input.value.trim()) {
      label.textContent = idle()
      return
    }
    const b = { prompt: input.value, seed, pid: state?.pid, rev: target ? selectionRev : state?.rev, target }
    label.textContent = '安全检测与估算中…'
    try {
      const result = await api('prepare', b)
      if (v !== seq) return
      q = result
      label.textContent = q.questions?.length
        ? '需确认实现方式 · 暂不调用模型'
        : q.later
          ? '加入队列 · 执行前重新估算'
          : q.max
            ? q.model +
              ' · 预计 ' +
              money(q.low) +
              '–' +
              money(q.high) +
              ' · 预估上限 ' +
              money(q.max) +
              (hy ? '（以云端账单为准）' : '')
            : '模型费用 ¥0 · ' + q.goal
      label.removeAttribute('title')
      if (q.estimate) tokenHint(label, q.estimate)
      return q
    } catch (err) {
      if (v === seq) {
        label.textContent = err.message
        if (err.code?.startsWith('SEC_')) {
          label.textContent = '安全检测 · 已拒绝\n' + err.message
          label.setAttribute('role', 'alert')
        }
        if (err.code === 'SCOPE_002' || err.code?.startsWith('SEC_')) {
          submit.disabled = true
          label.classList.add('refusal')
          label.textContent += ' · 未调用模型'
          label.title = '未创建任务，未调用模型'
        }
      }
    }
  }
  input.oninput = () => {
    label.removeAttribute('role')
    label.removeAttribute('title')
    label.classList.remove('refusal')
    label.textContent = idle()
    seq++
    q = null
    submit.disabled = false
    clearTimeout(timer)
    timer = setTimeout(estimate, 550)
  }
  input.onkeydown = (e) => {
    if (!e.isComposing && e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submit.click()
    }
  }
  async function send() {
    clearTimeout(timer)
    if (!input.value.trim()) {
      input.focus()
      return
    }
    if (saving) return
    if (dirty || state?.draft) {
      note('请先保存验证或撤销草稿')
      return
    }
    const job = await estimate()
    if (!job || job.prompt !== input.value.trim() || (job.target || null) !== (target || null)) return
    if (
      (target || job.max) &&
      !job.questions?.length &&
      !confirm(
        (job.max && hy
          ? 'DeepSeek按标价估算，实际费用以云端账单为准。需求和已有源码将提交腾讯云，请勿输入敏感信息。\n'
          : '') +
          '修改范围：' +
          (names[target] || target || '当前项目') +
          '\n' +
          job.prompt +
          '\n本轮预估上限 ' +
          money(job.max) +
          '，确认执行？',
      )
    )
      return
    q = null
    input.disabled = true
    try {
      await stream(job)
    } finally {
      input.disabled = false
    }
  }
}
let selectionRev
function resetTarget() {
  $('#screen iframe')?.clearMark?.()
  $('#screen')?.classList.remove('picking')
  target = null
  selectionRev = null
  if (state)
    $('#prompt').placeholder = state.queue?.tasks.length
      ? '按 Enter 加入队列，Shift + Enter 换行'
      : '描述下一步修改…'
  $('#target').replaceChildren()
  $('#prompt').oninput()
}
// 发布快照与当前工程可不同。访问链接指向线上快照，编辑入口始终打开最新工程。
function publishedProjects(wrap, projects) {
  const live = projects.filter((row) => row.live && row.url)
  const section = el(wrap, 'section', undefined, null, 'publishedProjects')
  section.setAttribute('aria-label', '已发布')
  const top = el(section, 'div', undefined, null, 'recentTop')
  const title = el(top, 'h2', '已发布')
  el(title, 'span', String(live.length))
  if (!live.length) {
    el(section, 'small', '发布上线后，网站和访问链接会显示在这里。')
    return
  }
  const list = el(section, 'div', undefined, null, 'recentGrid')
  for (const row of live) {
    const card = el(list, 'article', undefined, null, 'liveProject')
    const label = el(card, 'strong', row.liveTitle || row.title)
    label.title = label.textContent
    el(card, 'small', row.pendingChanges ? '线上版本 · 有修改未发布' : '线上版本 · 已同步')
    const actions = el(card, 'div')
    const link = el(actions, 'a', '访问网站 ↗')
    link.href = row.url
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    btn(actions, '继续编辑', () => {
      location.hash = row.id
    })
  }
}
async function home() {
  state = null
  const head = header()
  const projects = await api('list', { summary: true })
  if (projects.length) btn(head, '继续上次项目 ↗', () => (location.hash = projects[0].id))
  const wrap = el(main, 'div', undefined, null, 'wrap')
  const intro = el(wrap, 'div', undefined, null, 'intro')
  intro.innerHTML =
    '<h1>你想做一个什么<span>产品</span>？</h1><p>用一句话描述想法，和 Agent 一起创建、修改并发布网页。</p>'
  composer(intro, false)
  await marketplace(wrap)
  publishedProjects(wrap, projects)
  if (projects.length) {
    const top = el(wrap, 'div', undefined, null, 'recentTop')
    el(top, 'h2', '最近项目')
    const search = el(top, 'input')
    search.type = 'search'
    search.placeholder = '搜索项目'
    search.setAttribute('aria-label', '搜索项目')
    const list = el(wrap, 'div', undefined, null, 'recentGrid')
    let expanded = false
    const more = btn(
      wrap,
      '',
      () => {
        expanded = !expanded
        draw()
      },
      'showMore',
    )
    function draw() {
      const rows = projects.filter((r) => r.title.toLowerCase().includes(search.value.trim().toLowerCase()))
      list.replaceChildren()
      for (const row of rows.slice(0, expanded ? rows.length : 6)) {
        const item = btn(list, '', () => (location.hash = row.id), 'recent')
        el(item, 'strong', row.title)
        item.title = row.title
        el(
          item,
          'small',
          (row.live ? '已发布' : row.unfinished ? '未完成' : '草稿') +
            ' · ' +
            new Date(row.updated).toLocaleString('zh-CN', {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            }),
        )
      }
      if (!rows.length) el(list, 'small', '未找到匹配的项目')
      more.hidden = rows.length <= 6
      more.textContent = expanded ? '收起' : '查看全部 ' + rows.length + ' 个项目'
    }
    search.oninput = () => {
      expanded = false
      draw()
    }
    draw()
  }
}
let feed,
  syncTimer,
  queueKey = '',
  syncSerial = 0
async function stream(job) {
  const { pid } = await api('enqueue', job)
  seed = null
  if (!state) {
    history.pushState({}, '', '#' + pid)
    workspace(pid)
  } else {
    $('#prompt').value = ''
    resetTarget()
    await refresh(pid)
  }
}
function listenProject(pid) {
  feed?.close()
  clearTimeout(syncTimer)
  syncTimer = null
  const source = (feed = new EventSource('./api/events/' + pid))
  source.onmessage = (e) => {
    if (source !== feed) return
    const ev = JSON.parse(e.data)
    if (ev.partial) {
      if (!state?.active || dirty) return
      const summary = $('.timeline.busy summary')
      if (summary)
        summary.textContent =
          '正在编写 ' + ev.file + '…' + (summary.textContent.match(/ · [0-9]+ 步$/)?.[0] || '')
      content[ev.file] = ev.append ? (content[ev.file] || '') + ev.code : ev.code
      if (follow || selected === ev.file) showFile(ev.file, follow)
      return
    }
    if (!syncTimer)
      syncTimer = setTimeout(() => {
        syncTimer = null
        if (source === feed) refresh(pid)
      }, 60)
  }
  source.onerror = () => {
    if (source === feed) note('连接恢复中，任务保留在后台')
  }
}
function drawQueue(s) {
  const root = $('#pending'),
    q = s.queue
  if (!q) return
  const work = $('#work'),
    screen = $('#screen')
  const first = q.tasks[0]
  const idle = !s.active && !s.source && !s.queue.continue
  work.classList.toggle('waiting', idle)
  if (idle) {
    screen.replaceChildren()
    const symbol = el(screen, 'div')
    symbol.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 3v-3a2 2 0 0 1-1-2V6a2 2 0 0 1 2-2Z"/><path d="M8 9h8M8 13h5"/></svg>'
    el(
      screen,
      'strong',
      q.paused
        ? '队列已暂停'
        : first?.status === 'question'
          ? '等待确认实现方式'
          : first?.status === 'approval'
            ? '等待确认费用'
            : first
              ? '正在准备需求'
              : '等待生成',
    )
    el(
      screen,
      'small',
      first?.prompt ||
        (s.runs.at(-1)?.failure ? describe(s.runs.at(-1).failure) : s.runs.at(-1)?.status) ||
        '输入需求后，应用预览将在这里显示。',
    )
  }
  const task =
    first &&
    !s.active &&
    first.status !== 'running' &&
    (!q.paused || ['question', 'approval'].includes(first.status))
      ? first
      : null
  const waiting = q.tasks.filter((t) => t.status !== 'running' && t !== task)
  const current = $('#current')
  const key = JSON.stringify([s.pid, q.paused, q.reason, waiting, task, q.ahead, s.active])
  if (key === queueKey) return
  queueKey = key
  const folded = root.querySelector('details')?.open === false
  root.replaceChildren()
  if (!target)
    $('#prompt').placeholder =
      q.tasks.length || q.paused ? '按 Enter 加入队列，Shift + Enter 换行' : '描述下一步修改…'
  $('#send').textContent = q.tasks.length || q.paused ? '加入队列 ↑' : '发送 ↑'
  const action = async (op, t, data = {}) => {
    await api(op, { pid: s.pid, tid: t?.tid, ...data })
    await refresh(s.pid)
  }
  const identity = JSON.stringify([task, q.ahead])
  if (current.dataset.key !== identity) {
    current.dataset.key = identity
    current.replaceChildren()
    if (task) {
      el(current, 'div', task.prompt, null, 'bubble')
      const ask = task.status === 'question',
        approval = task.status === 'approval'
      const line = el(
        current,
        'details',
        undefined,
        null,
        'timeline ' + (ask || approval ? 'waitingAnswer' : 'busy'),
      )
      el(
        line,
        'summary',
        ask
          ? '产品经理 · 等待回答'
          : approval
            ? '产品经理 · 等待批准'
            : q.ahead > 0
              ? '等待执行 · 前方 ' + q.ahead + ' 项'
              : '正在准备需求',
      )
      el(
        line,
        'div',
        ask
          ? '已检查平台支持范围，请确认实现方式。'
          : approval
            ? '已更新需求和费用估算，确认后开始生成。'
            : '正在等待执行资源，尚未开始生成。',
        null,
        'event',
      )
      if (task.status === 'delayed') el(current, 'small', 'DeepSeek服务返回 429，稍后自动重试')
      if (task.status === 'question') {
        const card = el(current, 'section', undefined, null, 'ask')

        const groups = []
        for (const question of task.questions) {
          el(card, 'p', question.text)
          const list = []
          for (const option of [...question.options, '其他']) {
            const label = el(card, 'label'),
              c = el(label, 'input')
            c.type = question.multi ? 'checkbox' : 'radio'
            c.name = question.key
            c.checked = !list.length
            let extra
            if (option === '其他') {
              extra = el(label, 'input')
              extra.placeholder = '其他，请输入实现方式'
              extra.maxLength = 180
              extra.onfocus = () => (c.checked = true)
            } else el(label, 'span', option)
            list.push(() => (c.checked ? (extra ? extra.value.trim() : option) : null))
          }
          groups.push([question.key, list])
        }
        const foot = el(card, 'nav')
        btn(foot, '取消任务', () => action('remove', task))
        btn(
          foot,
          '确认并继续',
          () =>
            action('answer', task, {
              answers: Object.fromEntries(groups.map(([k, l]) => [k, l.map((f) => f()).filter(Boolean)])),
            }),
          'primary',
        )
      }
      if (task.status === 'approval') {
        const card = el(current, 'section', undefined, null, 'ask')
        el(card, 'b', '产品经理 · 请确认最新估算')
        el(
          card,
          'p',
          '将使用最新源码和已确认需求，提交腾讯云 TokenHub。标价估算上限 ' +
            money(task.cap) +
            '，以云端账单为准。请勿提交隐私信息。',
        )
        btn(card, '取消任务', () => action('remove', task))
        btn(card, '确认并开发', () => action('approve', task, { max: task.cap }), 'primary')
      }

      if (!ask && !approval) btn(current, '取消任务', () => action('remove', task))
      $('#chat').scrollTop = current.offsetTop - $('#chat').offsetTop
    }
  }
  if (!waiting.length && (!q.paused || q.continue)) return
  const box = el(root, 'details')
  box.open = !folded
  const bar = el(box, 'summary')
  el(
    bar,
    'strong',
    q.paused
      ? '已暂停' + (waiting.length ? ' · 队列 (' + waiting.length + ')' : '')
      : '队列 (' + waiting.length + ')',
  )
  function tool(host, title, icon, fn) {
    const b = btn(host, icon)
    b.onclick = async (e) => {
      e.preventDefault()
      e.stopPropagation()
      b.disabled = true
      try {
        await fn()
      } catch (err) {
        alert(err.message)
      } finally {
        b.disabled = false
      }
    }
    b.title = title
    b.setAttribute('aria-label', title)
    return b
  }
  tool(bar, q.paused ? '恢复队列' : '暂停队列', q.paused ? '▶' : 'Ⅱ', () =>
    action(q.paused ? 'resume' : 'pause'),
  )
  if (waiting.length)
    tool(bar, '清空等待任务', '×', () => {
      if (confirm('清空全部等待任务？正在执行的任务不受影响。'))
        return action('clear', null, { ids: waiting.map((t) => t.tid) })
    })
  if (q.paused)
    el(
      box,
      'small',
      s.draft
        ? '先保存或撤销草稿，再恢复队列。'
        : q.failure
          ? describe(q.failure)
          : q.reason || '恢复后按顺序继续',
    )
  waiting.forEach((task, i) => {
    const row = el(box, 'div', undefined, null, 'queueRow')
    el(row, 'small', String(i + 1).padStart(2, '0'))
    el(row, 'span', task.prompt).title = task.prompt
    tool(row, '编辑任务', '✎', () => {
      const promptText = prompt('编辑待办需求', task.prompt)
      if (promptText?.trim()) return action('edit', task, { prompt: promptText })
    })
    tool(row, '删除任务', '×', () => action('remove', task))
  })
}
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
function historyRun(chat, r) {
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
        () => {
          if (!Object.hasOwn(content, name)) return note('当前版本中没有该文件')
          follow = false
          if ($('#work').classList.contains('preview')) view('code')
          $('#files').reveal(name)
          showFile(name, active)
          $('#editor').scrollIntoView({ block: 'nearest' })
        },
        'fileJump' + (active ? ' writing' : interrupted ? ' interrupted' : ''),
      )
      link.title = '打开 ' + name
      link.dataset.file = name
    } else el(row, 'div', ev.role + ' · ' + ev.text)
  }
}
function workspace(pid) {
  const bar = header()
  el(bar, 'b', '工作台').id = 'name'
  const tools = el(bar, 'nav')
  tools.id = 'tools'
  const panes = el(main, 'div', undefined, null, 'panes')
  const side = el(panes, 'aside')
  const thread = el(side, 'div', undefined, null, 'chat')
  thread.id = 'chat'
  el(thread, 'div').id = 'history'
  el(thread, 'div').id = 'current'
  el(side, 'div').id = 'pending'
  composer(side, true)
  const area = el(panes, 'section', undefined, null, 'area')
  const nav = el(area, 'nav', undefined, null, 'tabs')
  for (const [t, c] of [
    ['预览', 'preview'],
    ['并排', 'both'],
    ['代码', 'code'],
  ])
    btn(nav, t, () => view(c))
  btn(nav, '圈选修改', () => {
    if (state?.source && JSON.parse(state.source).files) return openSelection()
    const selecting = !$('#screen').classList.contains('picking')
    resetTarget()
    view('preview')
    $('#screen').classList.toggle('picking', selecting)
    note(selecting ? '拖框或点击后自动分析选区 · 仅发送位置和元素标识 · Esc 取消' : '已取消圈选')
  })
  btn(nav, '手机视图', () => {
    if ($('#work').className === 'code') view('preview')
    $('#screen').classList.toggle('phone')
  })
  const icons = [
    '<path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4V20"/>',
    '<path d="m7 7-5 5 5 5m10-10 5 5-5 5m-3-14-4 18"/>',
    '<rect x="3" y="3" width="16" height="16" stroke-dasharray="3 4" rx="2"/><path fill="currentColor" d="m12 12 9 3-4 2-2 4Z"/>',
    '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>',
  ]
  Array.from(nav.children).forEach((b, i) => {
    b.title = b.textContent
    b.setAttribute('aria-label', b.title)
    b.setAttribute('aria-pressed', 'false')
    b.innerHTML =
      '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">' +
      icons[i] +
      '</svg>'
  })
  const work = el(area, 'div')
  work.id = 'work'
  const code = el(work, 'div')
  code.id = 'editor'
  const pane = explorer(code)
  const editor = el(pane, 'textarea')
  editor.spellcheck = false
  editor.id = 'source'
  editor.setAttribute('aria-label', '组件代码')
  editor.oninput = () => {
    follow = false
    dirty = true
    content[selected] = editor.value
    clearTimeout(draftTimer)
    draftTimer = setTimeout(() => storeDraft(), 700)
    note('尚未保存')
  }
  editor.onwheel = () => (follow = false)
  editor.onkeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') {
      e.preventDefault()
      $('#verify').click()
    }
  }
  const actions = el(code, 'nav')
  actions.id = 'saveActions'
  btn(actions, '保存并验证', () => withLoading('正在保存并验证', save), 'primary').id = 'verify'
  const pending = el(actions, 'span', undefined, null, 'saveSpinner')
  pending.setAttribute('role', 'status')
  pending.hidden = true
  btn(actions, '撤销草稿', async () => {
    clearTimeout(draftTimer)
    await saveChain
    await api('draft', { pid, rev: state.rev, draft: null })
    dirty = false
    await refresh(pid)
  })
  btn(actions, '跟随最新', () => {
    follow = true
    showFile(Object.keys(content).at(-1), true)
  })
  const versions = el(code, 'details')
  versions.id = 'versions'
  versions.hidden = true
  el(versions, 'summary', '保存记录')
  el(versions, 'div').id = 'versionRows'
  const diff = el(code, 'details')
  el(diff, 'summary', '本轮代码差异')
  el(diff, 'pre').id = 'diff'
  const screen = el(work, 'div', undefined, null, 'product')
  screen.id = 'screen'
  screen.innerHTML = '<div class="skeleton"></div>'
  function sync() {
    Array.from(nav.children).forEach((b, i) => {
      b.disabled = work.classList.contains('waiting')
      if (i >= 3) b.classList.toggle('active', screen.classList.contains(i === 3 ? 'picking' : 'phone'))
      b.setAttribute('aria-pressed', String(b.classList.contains('active')))
    })
  }
  const observer = new MutationObserver(sync)
  for (const n of [work, screen]) observer.observe(n, { attributes: true, attributeFilter: ['class'] })
  pick(screen)
  view(innerWidth < 950 ? 'preview' : 'both')
  state = { pid, rev: 0 }
  listenProject(pid)
  refresh(pid)
}
function view(c) {
  $('#work').className = c
  Array.from($('.tabs').children)
    .slice(0, 3)
    .forEach((b, i) => b.classList.toggle('active', c === ['preview', 'both', 'code'][i]))
}
function ink(container, number) {
  const ring = el(container, 'div', undefined, null, 'handRing')
  const ns = 'http://www.w3.org/2000/svg',
    svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 200 100')
  svg.setAttribute('preserveAspectRatio', 'none')
  ring.append(svg)
  for (let n = 0; n < 3; n++) {
    const path = document.createElementNS(ns, 'path'),
      points = []
    for (let i = 0; i <= 182; i++) {
      const a = i * 0.038 - 1.2 + n * 0.43
      const radius =
        1 + 0.018 * Math.sin(a * 3 + n) + 0.012 * Math.cos(a * 5 + n) + 0.005 * Math.sin(i * 7 + n)
      points.push(
        (i ? 'L' : 'M') +
          (100 + 99 * Math.cos(a) * radius).toFixed(2) +
          ' ' +
          (50 + 48 * Math.sin(a) * radius + 0.46 * Math.sin(i * 2.5 + n)).toFixed(2),
      )
    }
    path.setAttribute('d', points.join(''))
    path.setAttribute('vector-effect', 'non-scaling-stroke')
    svg.append(path)
  }
  if (number)
    btn(ring, String(number), () => selectionMode?.show(number - 1)).setAttribute(
      'aria-label',
      '查看选区 ' + number,
    )
  return ring
}
let selectionMode
// 选区编号只负责关联坐标和修改要求。一次提交绑定同一项目版本，禁止跨版本复用。
function openSelection() {
  if (!state?.source || state.active || state.draft || dirty || saving || state.queue.continue)
    return note('请在生成和保存完成后圈选')
  if (selectionMode) return
  const screen = $('#screen'),
    pid = state.pid,
    rev = state.rev,
    previous = $('#work').className
  resetTarget()
  view('preview')
  const shade = el(document.body, 'div', undefined, null, 'selectShade')
  const dock = el(document.body, 'section', undefined, null, 'regionDock')
  dock.setAttribute('aria-label', '选区修改清单')
  const header = el(dock, 'div', undefined, null, 'regionHead')
  el(header, 'b', '圈选修改')
  const rows = el(document.body, 'div', undefined, null, 'regionRows')
  const status = el(dock, 'small', '在预览中点击或拖动，选择要修改的区域。')
  status.setAttribute('role', 'status')
  const foot = el(dock, 'div', undefined, null, 'regionFoot')
  const items = []
  // 以预览 iframe 为坐标原点，补偿手机视图居中偏移和滚动距离。
  function paintInk() {
    screen.querySelectorAll('.handRing').forEach((n) => n.remove())
    const frame = screen.querySelector('iframe')
    if (!frame) return
    const a = frame.getBoundingClientRect(),
      b = screen.getBoundingClientRect()
    const occupied = []
    items.forEach(({ region }, i) => {
      const [x, y, w, h] = region.slice(3).split(' / ')[0].split(',').map(Number)
      const ring = ink(screen, i + 1)
      Object.assign(ring.style, {
        left: a.left - b.left + x + screen.scrollLeft - 6 + 'px',
        top: a.top - b.top + y + screen.scrollTop - 5 + 'px',
        width: Math.max(22, w + 10) + 'px',
        height: Math.max(22, h + 9) + 'px',
      })
      const badge = ring.querySelector('button'),
        box = badge.getBoundingClientRect()
      const cx = Math.min(b.right - 15, Math.max(b.left + 15, box.left + 12))
      const cy = Math.min(b.bottom - 15, Math.max(b.top + 15, box.top + 12))
      const side = cx > b.left + b.width / 2 ? -1 : 1
      for (let n = 0; n < 12; n++) {
        const px = cx + side * (n % 6) * 29,
          py = cy + (cy > b.top + b.height / 2 ? -29 : 29) * Math.floor(n / 6)
        if (
          px < b.left + 12 ||
          px > b.right - 12 ||
          occupied.some(([u, v]) => Math.abs(u - px) < 26 && Math.abs(v - py) < 26)
        )
          continue
        occupied.push([px, py])
        badge.style.transform = 'translate(' + (px - box.left - 12) + 'px,' + (py - box.top - 12) + 'px)'
        break
      }
    })
  }
  let editing = -1,
    busy = false,
    ticket = 0,
    pending = false,
    focused = 0
  function position() {
    const card = rows.children[focused],
      ring = screen.querySelectorAll('.handRing')[focused]
    if (!card || !ring || pending) return
    const r = ring.getBoundingClientRect(),
      w = card.offsetWidth,
      h = card.offsetHeight
    const right = r.right + 18 + w < innerWidth - 14,
      left = r.left > w + 32
    const x = right ? r.right + 18 : left ? r.left - w - 18 : (r.left + r.right - w) / 2
    const y = right || left ? r.top - 10 : r.bottom + h + 120 < innerHeight ? r.bottom + 12 : r.top - h - 12
    card.dataset.side = right ? 'right' : left ? 'left' : 'bottom'
    card.style.left = Math.max(15, Math.min(innerWidth - w - 15, x)) + 'px'
    card.style.top = Math.max(16, Math.min(innerHeight - h - 102, y)) + 'px'
  }
  const observer = new ResizeObserver(position)
  window.addEventListener('resize', position)
  function show(index) {
    focused = index
    editing = -1
    pending = false
    screen.classList.remove('picking')
    observer.disconnect()
    Array.from(rows.children).forEach((n, i) => {
      n.hidden = i !== index
      if (i === index) observer.observe(n)
    })
    position()
  }

  function close(force = false) {
    if (!force && (busy || (items.length && !confirm('退出将放弃未提交的选区修改，确认退出？')))) return
    ticket++
    selectionMode = null
    screen.querySelectorAll('.handRing').forEach((n) => n.remove())
    document.body.classList.remove('selectMode')
    shade.remove()
    dock.remove()
    rows.remove()
    observer.disconnect()
    window.removeEventListener('resize', position)
    screen.classList.remove('picking')
    screen.querySelector('iframe')?.clearMark?.()
    document.removeEventListener('keydown', escape)
    if ($('#work')) view(previous)
  }
  const escape = (e) => {
    if (e.key === 'Escape') close()
  }
  document.addEventListener('keydown', escape)
  btn(header, '退出', () => close())
  const again = btn(foot, '＋ 添加选区', () => arm(-1))
  const send = btn(
    foot,
    '提交',
    async () => {
      if (!items.length || busy) return
      if (state.rev !== rev || state.pid !== pid || state.active || dirty) {
        status.textContent = '项目已变化，请退出并重新圈选'
        return
      }
      const empty = items.findIndex((i) => !i.text.trim())
      if (empty >= 0) {
        show(empty)
        rows.children[empty].querySelector('textarea').focus()
        status.textContent = '请填写第 ' + (empty + 1) + ' 处修改要求'
        return
      }
      const prompt = items.map((i, n) => n + 1 + '. ' + i.text.trim()).join('\n')
      const target =
        items.length === 1 ? items[0].region : JSON.stringify(items.map((i, n) => [n + 1, i.region]))
      busy = true
      dock.inert = true
      rows.inert = true
      try {
        status.textContent = '安全检查与费用估算中…'
        const job = await api('prepare', { pid, rev, prompt, target })
        if (job.later || job.questions?.length) {
          status.textContent = '请先处理队列或明确可支持的网页修改'
          return
        }
        if (
          !confirm('提交 ' + items.length + ' 处修改，合并为一个版本。预估费用上限 ' + money(job.max) + '。')
        )
          return
        await api('enqueue', job)
        close(true)
        await refresh(pid)
      } catch (e) {
        status.textContent = e.message
      } finally {
        busy = false
        dock.inert = false
        rows.inert = false
      }
    },
    'primary',
  )
  function arm(index) {
    if (busy) return
    editing = index
    pending = true
    ticket++
    for (const c of rows.children) c.hidden = true
    screen.classList.add('picking')
    status.textContent = index < 0 ? '拖动框选或点击组件，Esc 退出' : '请重新圈选第 ' + (index + 1) + ' 项'
  }
  function draw() {
    paintInk()
    rows.replaceChildren()
    items.forEach((item, index) => {
      const card = el(rows, 'section', undefined, null, 'regionCard')
      const top = el(card, 'div', undefined, null, 'regionHead')
      const text = el(top, 'strong', index + 1 + ' · ' + item.label)
      text.title = item.region
      btn(top, '重选', () => arm(index))
      btn(top, '删除', () => {
        items.splice(index, 1)
        editing = -1
        focused = Math.max(0, index - 1)
        draw()
        if (!items.length) arm(-1)
      })
      const suggestions = el(card, 'div', undefined, null, 'regionIdeas')
      const input = el(card, 'textarea')
      input.placeholder = '输入修改要求，或选择上方建议'
      input.value = item.text
      input.maxLength = 180
      input.setAttribute('aria-label', '选区 ' + (index + 1) + ' 修改要求')
      input.oninput = () => {
        item.text = input.value
      }
      item.suggest = () => {
        suggestions.replaceChildren()
        if (item.message) el(suggestions, 'small', item.message)
        for (const idea of item.ideas)
          btn(suggestions, idea, () => {
            if (!input.value.includes(idea))
              input.value = (input.value.trim() ? [input.value, idea].join('，') : idea).slice(0, 180)
            item.text = input.value
            input.focus()
          })
      }
      item.suggest()
    })
    send.disabled = !items.length
    send.textContent = '提交'
    show(focused)
    again.disabled = items.length >= 6
  }
  async function accept(region) {
    if (!region || state.rev !== rev) {
      status.textContent = '未选中有效内容，请重新圈选'
      return
    }
    if (editing < 0 && items.length >= 6) {
      status.textContent = '一次最多提交 6 处修改'
      return
    }
    const index = editing < 0 ? items.length : editing
    const item = {
      region,
      text: items[index]?.text || '',
      ideas: [],
      label: /BUTTON|btn/.test(region) ? '按钮' : /INPUT|TEXTAREA/.test(region) ? '表单' : '页面区域',
      message: hy ? 'DeepSeek正在分析选区…' : '',
    }
    items[index] = item
    editing = -1
    pending = false
    focused = index
    screen.classList.remove('picking')
    draw()
    rows.scrollTop = rows.scrollHeight
    status.textContent = ''
    if (!hy) return
    try {
      const r = await api('suggest', { pid, rev, target: region })
      item.ideas = r.items
      item.message = ''
    } catch {
      item.message = '暂无建议，可以直接输入。'
    }
    if (items.includes(item) && dock.isConnected) item.suggest()
  }
  selectionMode = {
    close,
    accept,
    rev,
    show,
    get busy() {
      return busy
    },
    query() {
      const id = ++ticket
      return (region) => {
        if (ticket === id && !busy && dock.isConnected) accept(region)
      }
    },
  }
  document.body.classList.add('selectMode')
  draw()
  arm(-1)
}
function pick(screen) {
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !selectionMode && (target || screen.classList.contains('picking'))) {
      rect?.remove()
      rect = null
      resetTarget()
    }
  })
  screen.onpointercancel = () => {
    rect?.remove()
    rect = null
  }

  let rect, x, y
  screen.addEventListener(
    'pointerdown',
    (e) => {
      if (
        !e.isPrimary ||
        e.button !== 0 ||
        e.target.closest('.handRing button') ||
        selectionMode?.busy ||
        (!selectionMode && !screen.classList.contains('picking'))
      )
        return
      e.preventDefault()
      screen.setPointerCapture(e.pointerId)
      x = e.clientX
      y = e.clientY
      rect = ink(screen)
      rect.classList.add('drawing')
    },
    true,
  )
  screen.onpointermove = (e) => {
    if (rect)
      Object.assign(rect.style, {
        left: Math.min(x, e.clientX) + 'px',
        top: Math.min(y, e.clientY) + 'px',
        width: Math.abs(e.clientX - x) + 'px',
        height: Math.abs(e.clientY - y) + 'px',
      })
  }
  screen.onpointerup = (e) => {
    if (!rect) return
    rect.remove()
    rect = null
    const parts = [...screen.querySelectorAll('[data-part]')].filter((n) => {
      const r = n.getBoundingClientRect()
      return (
        r.left <= Math.max(x, e.clientX) &&
        r.right >= Math.min(x, e.clientX) &&
        r.top <= Math.max(y, e.clientY) &&
        r.bottom >= Math.min(y, e.clientY)
      )
    })
    const frame = screen.querySelector('iframe')
    if (frame?.query) {
      const r = frame.getBoundingClientRect()
      const left = Math.max(0, Math.min(x, e.clientX) - r.left),
        top = Math.max(0, Math.min(y, e.clientY) - r.top)
      const rev = state.rev
      const accept = selectionMode?.query()
      frame.query(
        left,
        top,
        Math.max(1, Math.min(r.width, Math.max(x, e.clientX) - r.left) - left),
        Math.max(1, Math.min(r.height, Math.max(y, e.clientY) - r.top) - top),
        (selection) => {
          if (accept) {
            frame.clearMark?.()
            return accept(selection)
          }
          if (!selection || rev !== state.rev) {
            note('未选中有效内容，请重新圈选')
            return
          }
          screen.classList.remove('picking')
          target = selection
          selectionRev = rev
          const panel = $('#target')
          panel.replaceChildren()
          const input = $('#prompt')
          input.placeholder = '只改选区，例如加上库存提醒…'
          const button = /BUTTON|button|btn/.test(target),
            form = /INPUT|FORM|TEXTAREA|SELECT/.test(target)
          const title = el(panel, 'strong', form ? '表单区域' : button ? '操作区域' : '页面选区')
          title.title = selection
          btn(panel, '重新圈选', () => $('.tabs button:nth-child(4)').click())
          btn(panel, '取消', resetTarget)
          const list = el(panel, 'div', undefined, null, 'choices')
          function options(items) {
            list.replaceChildren()
            for (const text of items)
              btn(list, text, () => {
                if (!input.value.includes(text)) input.value += (input.value.trim() ? '，' : '') + text
                input.oninput()
                input.focus()
              })
          }
          if (hy) {
            const info = el(panel, 'small', 'DeepSeek正在分析选区…', null, 'busyHint')
            info.setAttribute('role', 'status')
            setTimeout(async () => {
              if (!info.isConnected || target !== selection) return
              if (rev !== state.rev) {
                info.classList.remove('busyHint')
                info.textContent = '项目已更新，请重新圈选'
                return
              }
              try {
                const result = await api('suggest', { pid: state.pid, rev, target: selection })
                if (!info.isConnected || target !== selection) return
                if (rev !== state.rev) {
                  info.classList.remove('busyHint')
                  info.textContent = '项目已更新，请重新圈选'
                  return
                }
                options(result.items)
                info.textContent = result.cached
                  ? 'DeepSeek建议 · 已复用'
                  : 'DeepSeek建议 · ' + result.tokens + ' Tokens · 折合 ' + money(result.cost)
              } catch (e) {
                info.textContent = e.message + '，可继续手动修改'
              } finally {
                info.classList.remove('busyHint')
                refreshQuota()
              }
            }, 350)
          }
          input.oninput()
          input.focus()
        },
      )
      return
    }
    if (parts.length !== 1) {
      note('请仅选中一个组件')
      return
    }
    screen.classList.remove('picking')
    const n = parts[0]
    target = n.dataset.part
    selectionRev = state.rev
    const panel = $('#target')
    panel.replaceChildren()
    el(panel, 'strong', names[target])
    btn(panel, '取消', () => {
      resetTarget()
      note('已取消')
    })
    const suggestions = {
      header: ['标题居中', '标题放大'],
      gallery: ['悬停显示标题，点击打开大图', '手机每行两张'],
      tasks: ['增加优先级字段', '添加备注字段'],
      quote: ['增加 6% 税率', '取消折扣'],
      timer: ['改为 15 分钟'],
      page: ['加大圆角'],
    }
    if (!hy)
      for (const text of [...suggestions[target], '改为蓝色'])
        btn(panel, text, () => {
          $('#prompt').value = text
          $('#prompt').oninput()
        })
    $('#prompt').oninput()
    $('#prompt').focus()
  }
  screen.addEventListener(
    'click',
    (e) => {
      if (screen.classList.contains('picking') || target) {
        e.preventDefault()
        e.stopPropagation()
      }
    },
    true,
  )
}
let mirror, loading
const filename = (k) => (k.includes('.') ? k : k + '.json')
function explorer(editor) {
  const area = el(editor, 'div', undefined, null, 'sourceArea')
  const tree = el(area, 'div')
  tree.id = 'files'
  const search = el(tree, 'input')
  search.type = 'search'
  search.placeholder = '搜索文件'
  search.setAttribute('aria-label', '搜索文件')
  const nodes = el(tree, 'div', undefined, null, 'treeNodes')
  nodes.setAttribute('aria-label', '项目文件')
  const right = el(area, 'div', undefined, null, 'sourcePane')
  const bar = el(right, 'div', undefined, null, 'sourceBar')
  const toggle = btn(bar, '', () => open(!visible()))
  toggle.innerHTML =
    '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3" width="16" height="14" rx="2"/><path d="M8 3v14"/></svg>'
  toggle.setAttribute('aria-controls', 'files')
  const tab = el(bar, 'span', undefined, null, 'sourceTab')
  const closed = new Set()
  let compact = false,
    manual = null,
    cache = ''
  const visible = () => manual ?? !compact
  function open(v) {
    manual = v
    tree.hidden = !visible()
    toggle.title = visible() ? '收起文件树' : '展开文件树'
    toggle.setAttribute('aria-label', toggle.title)
    toggle.setAttribute('aria-expanded', String(visible()))
  }
  new ResizeObserver(([entry]) => {
    const width = entry.contentRect.width
    if (!width) return
    const next = width < 450
    if (compact !== next) {
      compact = next
      open(null)
    }
  }).observe(area)
  open(null)
  function paint() {
    const filter = search.value.trim().toLowerCase()
    const entries = Object.keys(content)
    const key = JSON.stringify([filter, entries, [...closed]])
    if (cache !== key) {
      cache = key
      nodes.replaceChildren()
      const groups = new Map()
      for (const k of entries) {
        if (!filename(k).toLowerCase().includes(filter)) continue
        const group =
          k === 'App.tsx'
            ? ''
            : k.endsWith('.tsx')
              ? '组件'
              : k.endsWith('.ts')
                ? '逻辑与类型'
                : k.endsWith('.css')
                  ? '样式'
                  : ''
        if (!groups.has(group)) groups.set(group, [])
        groups.get(group).push(k)
      }
      const folder = (name, root) => {
        const row = btn(
          nodes,
          name,
          () => {
            if (closed.has(name)) closed.delete(name)
            else closed.add(name)
            paint()
          },
          'folder' + (root ? ' root' : ''),
        )
        row.disabled = !!filter
        const expanded = !!filter || !closed.has(name)
        row.setAttribute('aria-expanded', String(expanded))
        row.title = root ? '源文件 · 按职责分组' : '按职责分组，不改变导入路径'
        return expanded
      }
      if (!groups.size) el(nodes, 'small', filter ? '没有匹配的文件' : '等待生成文件')
      else if (folder('src', true))
        for (const [group, list] of groups) {
          if (group && !folder(group, false)) continue
          for (const k of list) {
            const file = btn(
              nodes,
              filename(k),
              () => {
                follow = false
                showFile(k)
                if (compact) open(false)
              },
              'sourceFile' + (group ? ' nested' : ''),
            )
            file.dataset.key = k
            file.dataset.ext = filename(k).split('.').at(-1)
            file.title = filename(k)
            file.setAttribute('aria-label', filename(k))
          }
        }
    }
    tab.textContent = selected ? filename(selected) : '代码'
    for (const file of nodes.querySelectorAll('.sourceFile')) {
      const current = file.dataset.key === selected
      file.setAttribute('aria-current', String(current))
      if (current && follow && file.offsetParent && document.activeElement !== search) {
        if (
          file.offsetTop < nodes.scrollTop ||
          file.offsetTop + file.offsetHeight > nodes.scrollTop + nodes.clientHeight
        )
          nodes.scrollTop = file.offsetTop - nodes.clientHeight / 2
      }
    }
  }
  tree.reveal = (name) => {
    search.value = ''
    closed.clear()
    if (compact) open(false)
    paint()
    Array.from(nodes.querySelectorAll('.sourceFile'))
      .find((n) => n.dataset.key === name)
      ?.scrollIntoView({ block: 'nearest' })
  }
  tree.paint = paint
  search.oninput = paint
  search.onkeydown = (e) => {
    if (e.key === 'Enter') nodes.querySelector('.sourceFile')?.click()
    if (e.key === 'Escape') {
      search.value = ''
      paint()
      if (compact) open(false)
    }
  }
  area.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && compact) open(false)
  })
  right.onpointerdown = (e) => {
    if (compact && !toggle.contains(e.target)) open(false)
  }
  return right
}
function showFile(name, tail = false) {
  selected = name
  $('#files').paint()
  const edit = $('#source')
  edit.value = content[name] ?? ''
  if (mirror) {
    $('#monaco').style.display = name?.includes('.') ? '' : 'none'
    edit.style.display = name?.includes('.') ? 'none' : ''
  }
  if (name?.includes('.')) {
    if (!loading) {
      loading = true
      const css = el(document.head, 'link')
      css.rel = 'stylesheet'
      css.href = './editor.css'
      const script = el(document.head, 'script')
      script.onload = () => {
        const host = document.createElement('div')
        host.id = 'monaco'
        edit.before(host)
        mirror = window.codeView(host, edit)
        edit.style.display = 'none'
        host.onwheel = () => (follow = false)
        if (selected?.includes('.')) mirror(selected, true)
        else {
          host.style.display = 'none'
          edit.style.display = ''
        }
      }
      script.src = './editor.js'
    }
    mirror?.(name, tail)
  }
}
let saving = false
async function withLoading(message, fn) {
  if (saving || state.active) return
  saving = true
  const code = $('#editor'),
    screen = $('#screen'),
    indicator = $('.saveSpinner')
  indicator.hidden = false
  indicator.textContent = message + '…'
  code.setAttribute('aria-busy', 'true')
  screen.dataset.busy = message + '…'
  screen.setAttribute('aria-busy', 'true')
  $('#verify').disabled = true
  $('#source').readOnly = true
  if (selected?.includes('.')) mirror?.(selected, false)
  const controls = ['#tools', '#send', '#versionRows', '#saveActions button:not(#verify)']
  const locked = controls.flatMap((sel) => Array.from(document.querySelectorAll(sel)))
  for (const n of locked) n.inert = true
  try {
    await fn()
  } finally {
    saving = false
    indicator.hidden = true
    for (const n of locked) n.inert = false
    code.removeAttribute('aria-busy')
    screen.removeAttribute('aria-busy')
    delete screen.dataset.busy
    $('#verify').disabled = !!state.active
    $('#source').readOnly = !!state.active
    if (selected?.includes('.')) mirror?.(selected, false)
  }
}
function versionList(s) {
  const box = $('#versions'),
    rows = $('#versionRows'),
    entries = s.versions || []
  box.hidden = !entries.length
  box.querySelector('summary').textContent = '保存记录 · ' + entries.length
  rows.replaceChildren()
  for (const [index, v] of entries.entries()) {
    const row = el(rows, 'div', undefined, null, 'versionRow')
    const left = el(row, 'div')
    el(left, 'b', 'V' + v.num + '　' + v.kind)
    el(left, 'small', new Date(v.saved).toLocaleString('zh-CN', { hour12: false }))
    if (!index) {
      el(row, 'small', '当前版本')
      continue
    }
    const restore = btn(row, '回滚', async () => {
      if (dirty || state.draft) {
        note('请先保存或撤销草稿，再回滚')
        return
      }
      if (!confirm('回滚到 V' + v.num + '？将新增保存记录，原记录和已发布网站保留。')) return
      await withLoading('正在回滚', async () => {
        const result = await api('restore', { pid: s.pid, rev: s.rev, num: v.num })
        resetTarget()
        follow = false
        await refresh(s.pid)
        $('#versions').scrollTop = 0
        note('已恢复 V' + v.num + ' · 当前 V' + result.num)
      })
    })
    restore.title = '回滚到 V' + v.num
    restore.disabled = s.active
  }
}
// 先冻结本次草稿内容，再串行保存。下一次请求使用前一次保存返回的版本号。
function storeDraft() {
  const pid = state.pid,
    draft = JSON.stringify(content)
  saveChain = saveChain
    .then(async () => {
      const r = await api('draft', { pid, rev: state.rev, draft })
      state.rev = r.rev
      state.draft = draft
      note('草稿已保存')
    })
    .catch((e) => note(e.message))
  return saveChain
}
async function save() {
  clearTimeout(draftTimer)
  if (dirty) await storeDraft()
  else await saveChain
  const data = {}
  for (const [k, val] of Object.entries(content))
    try {
      data[k] = k.includes('.') ? val : JSON.parse(val)
    } catch (e) {
      showFile(k)
      note(k + '.json · ' + e.message)
      return
    }
  try {
    const result = await api('save', { pid: state.pid, rev: state.rev, code: encode(data) })
    dirty = false
    await refresh(state.pid)
    $('#versions').open = true
    $('#versions').scrollTop = 0
    note((result.interactionPending ? '已保存，交互待确认 · V' : '已保存并验证 · V') + result.num)
  } catch (err) {
    note(err.message)
  }
}
function templateDialog(s) {
  const dialog = el(document.body, 'dialog', undefined, null, 'templateDialog')
  dialog.setAttribute('aria-label', '存为模板')
  const header = el(dialog, 'div', undefined, null, 'templateTop')
  el(header, 'h2', '存为模板')
  const close = btn(header, '关闭', () => dialog.close())
  const intro = el(dialog, 'p', '保存到「我的模板」，仅当前浏览器会话可见。原项目保持不变。')
  const form = el(dialog, 'form')
  const name = el(el(form, 'label', '模板名称'), 'input')
  name.maxLength = 36
  name.required = true
  name.value = JSON.parse(s.source).header.title.slice(0, 36)
  const promptBox = el(el(form, 'label', '默认提示词'), 'textarea')
  promptBox.maxLength = 1200
  promptBox.required = true
  promptBox.value = (JSON.parse(s.runs[0]?.log || '[]')[0]?.text || name.value).slice(0, 1200)
  el(form, 'small', '自动替换常见邮箱、手机号和身份证号。请自行核对姓名、地址和其他私密内容。')
  const flow = el(dialog, 'ol', undefined, null, 'templateFlow')
  flow.hidden = true
  const stages = ['个人信息脱敏', '敏感凭据检查', '构建与安全校验', '保存到我的模板']
  const rows = stages.map((name, i) => {
    const item = el(flow, 'li')
    const icon = el(item, 'span', String(i + 1))
    const body = el(item, 'div')
    el(body, 'b', name)
    const detail = el(body, 'small', '等待中')
    return { item, icon, detail }
  })
  const info = el(dialog, 'p', undefined, null, 'templateStatus')
  info.setAttribute('role', 'status')
  const actions = el(dialog, 'nav')
  const submit = el(actions, 'button', '开始保存', null, 'primary')
  const view = btn(actions, '查看我的模板 ↗', () => location.assign('./?tab=mine'))
  view.hidden = true
  let busy = false,
    index = 0
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault()
  }
  dialog.onclose = () => dialog.remove()
  const paint = (i, cls, text) => {
    const { item, icon, detail } = rows[i]
    item.className = cls
    icon.textContent = cls === 'done' ? '✓' : cls === 'error' ? '!' : String(i + 1)
    detail.textContent = text
  }
  async function start(e) {
    e.preventDefault()
    if (busy || !form.reportValidity()) return
    if (!name.value.trim() || !promptBox.value.trim()) {
      info.textContent = '请填写名称和提示词'
      return
    }
    busy = true
    index = 0
    submit.disabled = true
    close.disabled = true
    submit.textContent = '处理中…'
    form.hidden = true
    flow.hidden = false
    info.textContent = ''
    rows.forEach((_, i) => paint(i, '', '等待中'))
    paint(0, 'running', '准备模板副本…')
    try {
      const res = await fetch('./api/template-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
        body: JSON.stringify({
          pid: s.pid,
          rev: s.rev,
          title: name.value.trim(),
          prompt: promptBox.value.trim(),
        }),
      })
      if (!res.ok) throw Error(describe(await res.json()))
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
      let pending = '',
        result
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) break
        pending += chunk.value
        const lines = pending.split('\n')
        pending = lines.pop()
        for (const line of lines) {
          if (!line.trim()) continue
          const data = JSON.parse(line)
          if (data.code) throw Error(describe(data))
          if (data.id) {
            result = data
            continue
          }
          if (data.index > 0) {
            await new Promise((resolve) => setTimeout(resolve, 170))
            paint(data.index - 1, 'done', data.detail)
          }
          index = data.index
          paint(
            index,
            'running',
            ['扫描模板副本…', '检查疑似密钥和密码…', '在隔离环境中验证…', '正在写入模板库…'][index],
          )
        }
      }
      if (!result) throw Error('连接中断，请先检查「我的模板」')
      paint(3, 'done', '已保存 · 仅自己可见')
      intro.textContent = '「' + result.title + '」已加入我的模板'
      info.textContent = '可直接克隆，或编辑提示词后创建新项目。'
      submit.hidden = true
      view.hidden = false
      note('模板已保存')
    } catch (err) {
      paint(index, 'error', '未完成')
      info.textContent = err.message
      form.hidden = false
      submit.textContent = '重新保存'
    } finally {
      busy = false
      close.disabled = false
      submit.disabled = false
    }
  }
  submit.onclick = start
  form.onsubmit = start
  dialog.showModal()
  name.focus()
}
function globalRelease(s) {
  if (dirty || s.draft || saving) return note('请先保存并验证草稿')
  const pending = JSON.parse(s.source)?.interactionPending
  const d = el(document.body, 'dialog', undefined, null, 'templateDialog world')
  d.setAttribute('aria-label', '全球发布')
  const head = el(d, 'div', undefined, null, 'templateTop')
  el(head, 'h2', '全球发布')
  const close = btn(head, '关闭', () => d.close())
  el(
    d,
    'p',
    (pending ? '部分交互未通过自动确认，建议先在预览中试用。' : '') +
      '将 V' +
      s.versions[0].num +
      ' 发布至广州公网源站。任何持链接者都可访问。配置 CDN 后将检查加速域名与源站版本。',
  )
  const flow = el(d, 'ol', undefined, null, 'templateFlow')
  const steps = [
    '检查构建版本',
    '发布公网快照',
    'EdgeOne CDN 接入与回源',
    '边缘缓存刷新与预热',
    '全球访问检测',
  ].map((name, i) => {
    const row = el(flow, 'li'),
      badge = el(row, 'span', String(i + 1)),
      body = el(row, 'div')
    el(body, 'b', name)
    const text = el(body, 'small', '等待中')
    return (cls, msg) => {
      row.className = cls
      badge.textContent = cls === 'done' ? '✓' : cls === 'error' ? '!' : String(i + 1)
      text.textContent = msg
    }
  })
  const grid = el(d, 'div', undefined, null, 'regionGrid')
  const labels = { SG: '新加坡', DE: '德国', US: '美国', AU: '澳大利亚' }
  const cells = {}
  for (const [key, name] of Object.entries(labels)) {
    const cell = el(grid, 'div')
    el(cell, 'b', name)
    cells[key] = el(cell, 'small', '待检测')
  }
  const link = el(d, 'a')
  link.target = '_blank'
  link.rel = 'noopener'
  const info = el(
    d,
    'p',
    '确认后将公开链接提交给 Globalping，检测结果可能公开。每个地区抽测一个节点，仅验证页面 HTTP 响应。',
  )
  info.setAttribute('role', 'status')
  const foot = el(d, 'nav')
  const action = btn(foot, '确认全球发布', run, 'primary')
  let published,
    busy = false
  d.oncancel = (e) => {
    if (busy) e.preventDefault()
  }
  d.onclose = () => d.remove()
  d.showModal()
  async function run() {
    busy = true
    close.disabled = true
    let stage = 0
    try {
      if (!published) {
        steps[0]('running', '正在核对版本…')
        const current = await api('get', { pid: s.pid })
        if (current.active || current.rev !== s.rev || current.draft || dirty)
          throw Error('版本变化，请关闭后刷新项目')
        steps[0]('done', 'V' + s.versions[0].num + ' · ' + (pending ? REVIEW_STATUS : '已构建'))
        stage = 1
        steps[1]('running', '正在发布…')
        published = await api('publish', { pid: s.pid, rev: s.rev })
        steps[1]('done', '广州 · 已公开')
        link.href = published.url
        link.textContent = published.url
        await refresh(s.pid)
      }
      stage = 2
      steps[2]('running', '检查域名与发布版本…')
      const edge = await api('edge', { pid: s.pid, rev: published.rev })
      steps[2](edge.status === 'ready' ? 'done' : edge.status, edge.message)
      steps[3]('skipped', '未接入批量刷新与预热 API')
      link.href = edge.url || published.url
      link.textContent = link.href
      stage = 4
      steps[4]('running', edge.url ? '检测 CDN 访问…' : '检测源站访问…')
      for (const c of Object.values(cells)) {
        c.textContent = '检测中…'
        c.className = ''
      }
      const r = await fetch('./api/regions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pid: s.pid, rev: published.rev, consent: true, edge: !!edge.url }),
      })
      if (!r.ok) throw Error(describe(await r.json()))
      let buf = '',
        done = false
      const successes = new Set()
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader()
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) break
        buf += chunk.value
        const lines = buf.split('\n')
        buf = lines.pop()
        for (const line of lines) {
          const data = JSON.parse(line)
          if (data.warning) throw Error(data.warning)
          if (data.done) done = true
          for (const item of data.regions || []) {
            const cell = cells[item.country]
            cell.className = item.status === 200 ? 'reachable' : 'unavailable'
            cell.textContent = item.status
              ? 'HTTP ' + item.status + (item.ms != null ? ' · ' + item.ms + ' ms' : '')
              : '未连通'
            if (item.status === 200) successes.add(item.country)
          }
        }
      }
      if (!done) throw Error('检测中断，请稍后重试')
      steps[4](successes.size === 4 ? 'done' : 'error', successes.size + ' / 4 个地区响应正常')
      info.textContent = '已发布。地区检测仅反映本次抽样结果，可随时下线。'
    } catch (e) {
      steps[stage]('error', stage === 4 ? '部分地区尚未确认' : '操作中断')
      info.textContent = (published ? '已发布，' : '') + e.message
    } finally {
      for (const c of Object.values(cells)) if (c.textContent === '检测中…') c.textContent = '未取得结果'
      action.textContent = published ? '重新检测' : '重试发布'
      busy = false
      close.disabled = false
    }
  }
}
function controls(s) {
  const nav = $('#tools')
  nav.replaceChildren()
  if (s.active) {
    btn(nav, '停止', () => api('stop', { pid: s.pid }))
    return
  }
  if (s.queue.continue) {
    const { trace, max } = s.queue.continue
    btn(
      nav,
      '继续',
      async () => {
        if (
          !confirm(
            '从停止位置继续，保留已有代码。包含最多 ' +
              MAX_REPAIRS +
              ' 次修复，本轮预估费用上限 ' +
              money(max) +
              '。',
          )
        )
          return
        await api('continue', { pid: s.pid, rev: s.rev, trace, max })
        await refresh(s.pid)
      },
      'primary',
    ).id = 'continueTask'
    return
  }
  if (s.url) {
    const a = el(nav, 'a', '打开网站 ↗')
    a.href = s.url
    a.target = '_blank'
    a.rel = 'noopener'
    btn(nav, '复制链接', async () => {
      try {
        await navigator.clipboard.writeText(s.url)
        note('已复制')
      } catch {
        prompt('复制访问地址', s.url)
      }
    })
    btn(nav, '下线', () => release(false))
  }
  async function release(live) {
    if (live && dirty) {
      note('请先保存验证')
      return
    }
    const warning =
      live && JSON.parse(s.source)?.interactionPending ? '部分交互待确认，建议先在预览中试用。' : ''
    if (!confirm(live ? warning + '公开当前版本？任何持链接者都可访问。' : '确认下线？')) return
    await api(live ? 'publish' : 'offline', { pid: s.pid, rev: s.rev })
    await refresh(s.pid)
  }
  if (s.source)
    btn(nav, '存为模板', () => {
      if (dirty || s.draft || saving) return note('请先保存并验证草稿')
      templateDialog(s)
    })
  if (s.source) btn(nav, s.url ? '更新发布' : '发布上线', () => release(true), 'primary')
  if (s.source) btn(nav, '全球发布', () => globalRelease(s), 'globe')
}
async function refresh(pid) {
  const ticket = ++syncSerial
  let s
  try {
    s = await api('get', { pid })
  } catch (e) {
    note(e.message)
    if (state?.active) setTimeout(() => refresh(pid), 1300)
    return
  }
  if (ticket !== syncSerial || location.hash !== '#' + pid) return
  if (state?.active && !s.active) note('本轮已结束')
  if (state?.active !== s.active || state?.runs?.at(-1)?.log !== s.runs.at(-1)?.log) refreshQuota()
  const changed = state?.source !== s.source
  state = s
  if (target && selectionRev !== s.rev) {
    note('项目已更新，请重新圈选')
  }
  drawQueue(s)
  if (dirty && !s.active) return
  const run = s.runs.at(-1),
    fingerprint = JSON.stringify({ ...s, queue: undefined })
  if (fingerprint !== seen) {
    seen = fingerprint
    const stopped = s.queue.continue && JSON.parse(run.log)[0]?.checkpoint
    versionList(s)
    controls(s)
    $('#source').readOnly = !!(s.active || saving || s.queue.continue)
    $('#verify').disabled = !!(s.active || saving || s.queue.continue)
    if (s.queue.continue && !s.source) {
      if ($('#work').classList.contains('preview')) view('both')
      const screen = $('#screen')
      screen.replaceChildren()
      const panel = el(screen, 'div', undefined, null, 'stopCard')
      el(panel, 'strong', '生成已停止')
      const count = Object.keys(stopped?.files || {}).length
      el(panel, 'p', count ? '已保留 ' + count + ' 个文件的生成进度。' : '尚未输出源码，可以继续生成。')
      btn(panel, '继续生成', () => $('#continueTask').click(), 'primary')
    }
    const chat = $('#history')
    chat.replaceChildren()
    for (const r of s.runs) {
      const events = JSON.parse(r.log)
      historyRun(chat, r)
      const cost = r.settled
        ? ([MODEL_LABEL, '混元 Hy4 Flash'].includes(events[0]?.model) ? '标价折合 ' : '') + money(r.price)
        : '用量待确认'
      if (r.failure && r.status !== r.failure.message) {
        const diag = el(chat, 'details')
        el(diag, 'summary', '查看诊断')
        el(diag, 'pre', r.status)
      }
      if (r.failure || r.status === '已停止')
        el(
          chat,
          'small',
          (r.failure ? describe(r.failure) : r.status) + ' · ' + r.trace,
          null,
          'failureDetail',
        )
      else
        el(
          chat,
          'small',
          r.status +
            ' · ' +
            (events[0]?.max ? '预计 ' + money(events[0].low) + '–' + money(events[0].high) + ' / ' : '') +
            cost +
            ' · ' +
            r.trace,
        )
      if (!s.active && r === run && s.queue.repair?.trace === r.trace) {
        const retry = btn(
          chat,
          '继续修复 · ' + MAX_REPAIRS + ' 次',
          async () => {
            if (dirty || saving) {
              note('请先保存或撤销草稿')
              return
            }
            const { trace, max } = s.queue.repair
            if (
              !confirm(
                '从失败源码继续验证，最多再调用DeepSeek修复 ' +
                  MAX_REPAIRS +
                  ' 次，预估上限 ' +
                  money(max) +
                  '。成功后保存新版本并继续待处理队列。',
              )
            )
              return
            retry.disabled = true
            try {
              await api('repair', { pid: s.pid, rev: s.rev, trace, max })
              await refresh(s.pid)
            } catch (e) {
              retry.disabled = false
              note(e.message)
            }
          },
          'primary',
        )
      } else if (!s.active && r === run && !s.queue.continue && !delivered(r.status))
        btn(chat, '重试', () => {
          $('#prompt').value = events[0]?.text || ''
          $('#prompt').oninput()
          $('#prompt').focus()
          if (s.queue.paused) note('提交后请恢复队列')
        })
    }
    if (!$('#current').children.length) $('#chat').scrollTop = $('#chat').scrollHeight
    const live = JSON.parse(s.source) || {},
      patches = JSON.parse(run?.log || '[]').filter((ev) => ev.file)
    if (s.active) for (const ev of patches) if (!ev.file.includes('.')) live[ev.file] = JSON.parse(ev.code)
    content = s.draft
      ? JSON.parse(s.draft)
      : live.files || Object.fromEntries(Object.entries(live).map(([k, v]) => [k, encode(v)]))
    if (stopped) Object.assign(content, stopped.files)
    if (s.active) {
      for (const ev of patches) if (ev.file.includes('.')) content[ev.file] = ev.code
      Object.assign(content, s.queue.current || {})
    }
    const invalid =
      live.files || s.active || stopped
        ? null
        : Object.keys(content).find((k) => {
            try {
              JSON.parse(content[k])
              return false
            } catch {
              return true
            }
          })
    const key =
      invalid ||
      (follow
        ? Object.keys(stopped?.files || s.queue.current || {}).at(-1) || patches.at(-1)?.file
        : selected)
    const oldScroll = $('#source').scrollTop
    showFile(key in content ? key : Object.keys(content)[0])
    if (!follow) $('#source').scrollTop = oldScroll
    const diff = $('#diff')
    diff.replaceChildren()
    for (const ev of patches) if (!ev.silent) addDiff(ev)
    if (follow && patches.length && patches.at(-1).before)
      diff.parentElement.scrollTop = diff.parentElement.scrollHeight
    if (follow && !s.draft && patches.length && content[key] === patches.at(-1).code)
      highlight(patches.at(-1))
    if (live.header) {
      $('#name').textContent = live.header.title
      if (changed || !$('#screen').children.length || $('#screen .skeleton'))
        render(live, 'preview-' + pid, $('#screen'))
    } else if (s.active && !$('#screen .skeleton')) $('#screen').innerHTML = '<div class="skeleton"></div>'
    if (s.draft) {
      dirty = true
      note('已恢复草稿 · 预览为上次通过版本')
    }
  }
}
window.onhashchange = () => location.reload()
window.onbeforeunload = (e) => {
  if (dirty && JSON.stringify(content) !== state.draft) {
    e.preventDefault()
    e.returnValue = ''
  }
}
const { hy, site } = await api('session')
window.previewHost = site
if (location.hash.length > 1) workspace(location.hash.slice(1))
else await home()
function addDiff(ev) {
  const diff = $('#diff'),
    old = ev.before ? ev.before.split('\n') : [],
    next = ev.code.split('\n')
  el(diff, 'strong', filename(ev.file))
  let start = 0,
    end = 0
  while (start < old.length && start < next.length && old[start] === next[start]) start++
  while (end < old.length - start && end < next.length - start && old.at(-1 - end) === next.at(-1 - end))
    end++
  for (let i = start; i < old.length - end; i++) el(diff, 'div', '− ' + (i + 1) + '  ' + old[i], null, 'red')
  for (let i = start; i < next.length - end; i++)
    el(diff, 'div', '+ ' + (i + 1) + '  ' + next[i], null, 'green')
}
function highlight(ev) {
  const edit = $('#source'),
    old = ev.before.split('\n'),
    next = ev.code.split('\n')
  const i = next.findIndex((s, k) => s !== old[k])
  if (i < 0) return
  const pos = next.slice(0, i).reduce((n, s) => n + s.length + 1, 0)
  edit.setSelectionRange(pos, pos + next[i].length)
  edit.scrollTop = Math.max(0, (i - 3) * 23)
  edit.title = ev.file + '.json · 第 ' + (i + 1) + ' 行'
}
async function marketplace(wrap) {
  let catalog = await api('templates', {}),
    category = new URLSearchParams(location.search).get('tab') === 'mine' ? '我的模板' : '全部'
  const top = el(wrap, 'div', undefined, null, 'heading')
  el(top, 'h2', '模板广场')
  const search = el(top, 'input')
  search.placeholder = '搜索模板与提示词'
  search.type = 'search'
  const cats = el(wrap, 'nav', undefined, null, 'categories')
  const gallery = el(wrap, 'div', undefined, null, 'cards')
  for (const cat of ['全部', 'PC 网页', 'Web H5', '我的模板'])
    btn(cats, cat, () => {
      category = cat
      draw()
    })
  search.oninput = draw
  function edit(t, custom = t.prompt) {
    const input = $('#prompt')
    seed = t.id
    input.value = custom
    input.dispatchEvent(new Event('input'))
    const chip = $('#target')
    chip.replaceChildren()
    el(chip, 'strong', '克隆自 · ' + t.title)
    btn(chip, '× 取消', () => {
      seed = null
      chip.replaceChildren()
      input.value = ''
      input.dispatchEvent(new Event('input'))
    })
    input.focus()
    input.setSelectionRange(custom.length, custom.length)
  }
  async function use(t, prompt = t.prompt) {
    const q = await api('prepare', { prompt, seed: t.id })
    if (q.max && !confirm('本次模型预估费用上限 ' + money(q.max) + '，确认继续？')) return
    await stream(q)
  }
  function preview(t) {
    const dlg = el(
      document.body,
      'dialog',
      undefined,
      null,
      t.group === 'PC 网页' ? 'inspector desktopPreview' : 'inspector',
    )
    const panel = el(dlg, 'div', undefined, null, 'product')
    const info = el(dlg, 'section')
    const top = el(info, 'nav')
    el(top, 'h2', t.title)
    btn(top, '关闭', () => dlg.close())
    el(info, 'small', '交互预览 · 演示数据不会复制到新项目')
    const editor = el(info, 'textarea')
    editor.value = t.prompt
    editor.maxLength = 1200
    editor.setAttribute('aria-label', '模板提示词')
    btn(
      info,
      '克隆并创建',
      async () => {
        const text = editor.value.trim()
        if (!text) return
        dlg.close()
        await use(t, text)
      },
      'primary',
    )
    btn(info, '编辑提示词', () => {
      dlg.close()
      edit(t, editor.value)
    })
    dlg.onclose = () => dlg.remove()
    dlg.showModal()
    render(JSON.parse(t.source), 'sandbox-' + t.id, panel)
  }
  function draw() {
    gallery.replaceChildren()
    Array.from(cats.children).forEach((n) => n.classList.toggle('active', n.textContent === category))
    for (const t of catalog) {
      const app = JSON.parse(t.source),
        h = app.header,
        type = h.type,
        own = !t.id.startsWith('preset-')
      if (category !== '全部' && (category === '我的模板' ? !own : category !== t.group)) continue
      if (!(t.title + t.prompt + h.title).toLowerCase().includes(search.value.trim().toLowerCase())) continue
      const card = el(gallery, 'article', undefined, null, 'card')
      const thumb = btn(card, '', () => preview(t), 'thumb ' + type)
      thumb.setAttribute('aria-label', '预览 ' + t.title)
      if (t.cover) {
        const img = el(thumb, 'img')
        img.src = '.' + t.cover
        img.alt = ''
        img.loading = 'lazy'
      } else {
        const box = el(thumb, 'div')
        el(box, 'b', h.title).style.color = h.color
        el(box, 'small', t.prompt.slice(0, 52))
      }
      el(thumb, 'span', '交互预览 ↗')
      const title = el(card, 'div', undefined, null, 'heading')
      el(title, 'h3', t.title)
      el(title, 'small', own ? '我的模板' : t.group)
      const actions = el(card, 'nav')
      btn(actions, '直接使用', () => use(t))
      btn(actions, '编辑提示词', () => edit(t), 'quiet')
      btn(actions, '克隆', () => preview(t), 'quiet')
      if (own)
        btn(
          actions,
          '移除',
          async () => {
            if (confirm('移除这个模板？已创建的项目将保留。')) {
              await api('template-remove', { id: t.id })
              catalog = catalog.filter((x) => x.id !== t.id)
              draw()
            }
          },
          'quiet',
        )
    }
    if (!gallery.childElementCount)
      el(
        gallery,
        'p',
        category === '我的模板' ? '在工作台点击「存为模板」即可在此复用。' : '未找到匹配的模板。',
      )
  }
  draw()
  if (category === '我的模板') top.scrollIntoView({ block: 'start' })
}

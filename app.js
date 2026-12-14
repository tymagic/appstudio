// 工作台只消费服务端确认的任务与版本状态。编辑中的草稿独立保存，不能被进度推送覆盖。
import { el, btn, render } from './runtime.js'
import { MAX_REPAIRS, names, encode, delivered, MODEL_LABEL } from './agents.mjs'
import { $, money, api, describe, note } from './src/web/client.js'
import { createQueuePanel } from './src/web/queue-panel.js'
import { createSelection } from './src/web/selection.js'
import { historyRun } from './src/web/timeline.js'
import { templateDialog, globalRelease } from './src/web/release.js'
import { marketplace } from './src/web/marketplace.js'
const main = document.querySelector('main')
let seed = null,
  state,
  selected,
  content = {},
  timer,
  seq = 0,
  draftTimer,
  saveChain = Promise.resolve(),
  dirty = false,
  seen = '',
  follow = true
function logo(p) {
  const a = el(p, 'a', undefined, null, 'brand')
  a.href = './'
  a.innerHTML =
    '<svg viewBox="0 0 40 40" width="35" height="35"><path d="M20 12V4" stroke="#26231b" stroke-width="2"/><circle cx="20" cy="4" r="3" fill="#ffb101"/><rect x="2" y="10" width="36" height="26" rx="10" fill="#ffd34e" stroke="#e4a71f"/><rect x="7" y="16" width="26" height="13" rx="6" fill="#282823"/><path d="M14 21v3m12-3v3" stroke="white" stroke-width="3" stroke-linecap="round"/></svg> App Studio'
}
function header() {
  if (!$('.demoExpiry') && Date.now() < Date.parse('2026-12-18T23:39:33+08:00')) {
    const footer = el(document.body, 'footer', '出于成本考虑，DEMO', null, 'demoExpiry')
    el(footer, 'strong', '服务器仍将于 2026 年 12 月 18 日 23:39 自动销毁')
    footer.append('（北京时间）。请提前备份项目。')
  }
  main.replaceChildren()
  const bar = el(main, 'header')
  logo(bar)
  return bar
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
// 只有明确点击主操作才提交。关闭、Esc 和返回编辑都保留原始需求。
function confirmGeneration(job, scope) {
  const dialog = el(document.body, 'dialog', undefined, null, 'generationDialog')
  dialog.setAttribute('aria-labelledby', 'generationTitle')
  dialog.setAttribute('aria-describedby', 'generationRequest')
  const top = el(dialog, 'div', undefined, null, 'generationTop')
  const mark = el(top, 'span')
  mark.innerHTML =
    '<svg aria-hidden="true" width="26" height="26" viewBox="0 0 28 28" stroke="#362908" stroke-width="1.6" stroke-linejoin="round"><path fill="#ffca37" d="M11 5Q12 14 21 15Q12 16 11 25Q10 16 1 15Q10 14 11 5Z"/><path fill="#fff" d="M21 1Q22 6 27 7Q22 8 21 13Q20 8 15 7Q20 6 21 1Z"/></svg>'
  const heading = el(top, 'div')
  el(heading, 'h2', job.pid ? '确认修改' : '确认创建').id = 'generationTitle'
  el(heading, 'small', job.model || MODEL_LABEL)
  const close = btn(top, '×', () => dialog.close())
  close.setAttribute('aria-label', '关闭')
  const request = el(dialog, 'div', undefined, null, 'generationRequest')
  el(
    request,
    'small',
    scope ? '修改范围 · ' + scope : job.pid ? '当前项目 · 修改需求' : job.seed ? '基于模板创建' : '创建需求',
  )
  el(request, 'div', job.prompt).id = 'generationRequest'
  if (job.max && hy) {
    const notice = el(dialog, 'p')
    notice.innerHTML =
      '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 2 3 6v6q0 6 9 10 9-4 9-10V6Z"/><path d="m8 12 3 3 5-6"/></svg>'
    el(notice, 'span', '需求和已有源码将提交至腾讯云，模型调用可能产生费用。请勿包含敏感信息。')
  }
  const actions = el(dialog, 'div', undefined, null, 'generationActions')
  btn(actions, '返回编辑', () => dialog.close()).autofocus = true
  btn(actions, job.pid ? '确认修改' : '开始生成', () => dialog.close('submit'), 'primary')
  dialog.onkeydown = (e) => e.stopPropagation()
  return new Promise((resolve) => {
    dialog.onclose = () => {
      dialog.remove()
      resolve(dialog.returnValue === 'submit')
    }
    dialog.showModal()
  })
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
  async function prepareRequest() {
    const v = ++seq
    q = null
    submit.disabled = sending
    label.classList.remove('refusal')
    if (!input.value.trim()) {
      label.textContent = idle()
      return
    }
    const b = {
      prompt: input.value,
      seed,
      pid: state?.pid,
      rev: region.target ? region.revision : state?.rev,
      target: region.target,
    }
    label.textContent = '安全检测中…'
    try {
      const result = await api('prepare', b)
      if (v !== seq) return
      q = result
      label.textContent = q.questions?.length
        ? '需确认实现方式 · 暂不调用模型'
        : q.later
          ? '加入队列 · 等待执行'
          : '已通过安全检测'
      label.removeAttribute('title')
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
    timer = setTimeout(prepareRequest, 550)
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
    const job = await prepareRequest()
    const target = region.target
    if (!job || job.prompt !== input.value.trim() || (job.target || null) !== (target || null)) return
    if (
      (target || job.max) &&
      !job.questions?.length &&
      !(await confirmGeneration(job, names[target] || target))
    ) {
      input.focus()
      return
    }
    q = null
    input.disabled = true
    try {
      await stream(job)
    } finally {
      input.disabled = false
    }
  }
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
  await marketplace(wrap, {
    setSeed: (value) => {
      seed = value
    },
    stream,
    confirmGeneration,
  })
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
function openTimelineFile(name, active) {
  if (!Object.hasOwn(content, name)) return note('当前版本中没有该文件')
  follow = false
  if ($('#work').classList.contains('preview')) view('code')
  $('#files').reveal(name)
  showFile(name, active)
  $('#editor').scrollIntoView({ block: 'nearest' })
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
        if (!confirm('从停止位置继续，保留已有代码。包含最多 ' + MAX_REPAIRS + ' 次修复，确认继续？')) return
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
    btn(nav, '发布到模板广场', () => {
      if (dirty || s.draft || saving) return note('请先保存并验证草稿')
      templateDialog(s)
    })
  if (s.source) btn(nav, s.url ? '更新发布' : '发布上线', () => release(true), 'primary')
  if (s.source) btn(nav, '全球发布', () => globalRelease(s, { isDirty, isSaving, refresh }), 'globe')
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
  if (region.target && region.revision !== s.rev) {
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
      historyRun(chat, r, openTimelineFile)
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
      else el(chat, 'small', r.status + ' · ' + cost + ' · ' + r.trace)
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
                  ' 次。成功后保存新版本并继续待处理队列。',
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
const isDirty = () => dirty,
  isSaving = () => saving
const region = createSelection({ getState: () => state, isDirty, isSaving, view, refresh, refreshQuota, hy })
const { resetTarget, openSelection, pick } = region
const drawQueue = createQueuePanel({ refresh, hasTarget: () => !!region.target })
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

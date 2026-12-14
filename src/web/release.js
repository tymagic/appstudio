import { el, btn } from '../../runtime.js'
import { REVIEW_STATUS } from '../../agents.mjs'
import { api, describe, note } from './client.js'
export function templateDialog(s) {
  const dialog = el(document.body, 'dialog', undefined, null, 'templateDialog')
  dialog.setAttribute('aria-label', '发布到模板广场')
  const header = el(dialog, 'div', undefined, null, 'templateTop')
  el(header, 'h2', '发布到模板广场')
  const close = btn(header, '关闭', () => dialog.close())
  const intro = el(
    dialog,
    'p',
    '所有访客都能查看和克隆模板的提示词与源码。发布的是当前版本的独立副本，原项目保持私有。',
  )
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
  const stages = ['个人信息脱敏', '敏感凭据检查', '构建与安全校验', '发布至模板广场']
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
  const submit = el(actions, 'button', '确认公开发布', null, 'primary')
  const view = btn(actions, '查看模板广场 ↗', () => location.assign('./?tab=community'))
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
          publish: true,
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
            ['扫描模板副本…', '检查疑似密钥和密码…', '在隔离环境中验证…', '正在发布到模板广场…'][index],
          )
        }
      }
      if (!result) throw Error('连接中断，请先检查模板广场')
      paint(3, 'done', '已发布 · 所有人可见')
      intro.textContent = '「' + result.title + '」已发布到模板广场'
      info.textContent = '可直接克隆，或编辑提示词后创建新项目。'
      submit.hidden = true
      view.hidden = false
      note('模板已公开发布')
    } catch (err) {
      paint(index, 'error', '未完成')
      info.textContent = err.message
      form.hidden = false
      submit.textContent = '重新公开发布'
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
export function globalRelease(s, { isDirty, isSaving, refresh }) {
  if (isDirty() || s.draft || isSaving()) return note('请先保存并验证草稿')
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
        if (current.active || current.rev !== s.rev || current.draft || isDirty())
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

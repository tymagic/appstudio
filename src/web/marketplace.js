import { el, btn, render } from '../../runtime.js'
import { $, api, note } from './client.js'
export async function marketplace(wrap, { setSeed, stream, confirmGeneration }) {
  let catalog = await api('templates', {}),
    category =
      { mine: '我的模板', community: '社区模板' }[new URLSearchParams(location.search).get('tab')] || '全部'
  const top = el(wrap, 'div', undefined, null, 'heading')
  el(top, 'h2', '模板广场')
  const search = el(top, 'input')
  search.placeholder = '搜索模板与提示词'
  search.type = 'search'
  const cats = el(wrap, 'nav', undefined, null, 'categories')
  const gallery = el(wrap, 'div', undefined, null, 'cards')
  for (const cat of ['全部', 'PC 网页', 'Web H5', '社区模板', '我的模板'])
    btn(cats, cat, () => {
      category = cat
      draw()
    })
  search.oninput = draw
  function edit(t, custom = t.prompt) {
    const input = $('#prompt')
    setSeed(t.id)
    input.value = custom
    input.dispatchEvent(new Event('input'))
    const chip = $('#target')
    chip.replaceChildren()
    el(chip, 'strong', '克隆自 · ' + t.title)
    btn(chip, '× 取消', () => {
      setSeed(null)
      chip.replaceChildren()
      input.value = ''
      input.dispatchEvent(new Event('input'))
    })
    input.focus()
    input.setSelectionRange(custom.length, custom.length)
  }
  async function use(t, prompt = t.prompt) {
    const q = await api('prepare', { prompt, seed: t.id })
    if (q.max && !(await confirmGeneration(q))) return
    await stream(q)
  }
  async function preview(t) {
    let source = t.source
    if (!source) {
      try {
        source = (await api('template-preview', { id: t.id })).source
      } catch (err) {
        note(err.message)
        return
      }
    }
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
    render(JSON.parse(source), 'sandbox-' + t.id, panel)
  }
  function draw() {
    gallery.replaceChildren()
    Array.from(cats.children).forEach((n) => n.classList.toggle('active', n.textContent === category))
    for (const t of catalog) {
      const h = t.source ? JSON.parse(t.source).header : { title: t.heading || t.title, color: t.color },
        type = h.type || 'community',
        own = !!t.mine,
        group = t.shared ? '社区模板' : t.group
      if (category !== '全部' && (category === '我的模板' ? !own : category !== group)) continue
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
      el(title, 'small', own ? (t.shared ? '我发布的 · 公开' : '仅自己可见') : group)
      const actions = el(card, 'nav')
      btn(actions, '直接使用', () => use(t))
      btn(actions, '编辑提示词', () => edit(t), 'quiet')
      btn(actions, '克隆', () => preview(t), 'quiet')
      if (own)
        btn(
          actions,
          t.shared ? '撤下' : '移除',
          async () => {
            if (
              confirm(
                t.shared ? '从模板广场撤下？已克隆的项目将保留。' : '移除这个模板？已创建的项目将保留。',
              )
            ) {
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
        category === '我的模板' ? '在工作台点击「发布到模板广场」即可在此复用。' : '未找到匹配的模板。',
      )
  }
  draw()
  if (category !== '全部') top.scrollIntoView({ block: 'start' })
}

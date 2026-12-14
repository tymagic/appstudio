// 工作台预览与发布站点共用渲染逻辑，浏览器状态按来源和项目隔离。
export function el(parent, tag, text, click, cls) {
  const n = document.createElement(tag)
  parent.append(n)
  if (text !== undefined) n.textContent = text
  if (cls) n.className = cls
  if (click)
    n.onclick = async () => {
      n.disabled = true
      try {
        await click()
      } catch (e) {
        alert(e.message)
      } finally {
        n.disabled = false
      }
    }
  return n
}
export const btn = (p, t, f, c) => el(p, 'button', t, f, c)
const photos = [
  '1470770841072-f978cf4d019e',
  '1531123897727-8f129e1688ce',
  '1464822759023-fed622ff2c3b',
  '1524504388940-b1c1722653e1',
  '1500530855697-b586d89ba3ee',
  '1534528741775-53994a69daeb',
]
function gallery(root, m) {
  const nav = el(root, 'nav'),
    grid = el(root, 'div', undefined, null, 'grid' + (m.hover ? ' hover' : ''))
  grid.style.setProperty('--cols', m.columns)
  grid.style.setProperty('--mobile', m.mobile)
  function show(i) {
    grid.replaceChildren()
    Array.from(nav.children).forEach((n, k) => n.classList.toggle('active', k === i))
    photos.forEach((f, k) => {
      if (i && i !== (k % 2) + 1) return
      const label = ['湖畔', '夜色', '山巅', '片刻', '远途', '目光'][k]
      const card = el(grid, m.zoom ? 'button' : 'figure')
      const img = el(card, 'img')
      img.src = (location.pathname.startsWith('/appstudio/') ? './assets/' : '/assets/') + f + '.jpg'
      img.alt = label
      el(card, 'span', label + '  ·  ' + m.categories[k % 2])
      if (m.zoom)
        card.onclick = () => {
          const dlg = el(root, 'dialog')
          dlg.append(img.cloneNode())
          btn(dlg, '关闭', () => dlg.close())
          dlg.onclose = () => dlg.remove()
          dlg.showModal()
        }
    })
  }
  ;['全部', ...m.categories].forEach((t, i) => btn(nav, t, () => show(i)))
  show(0)
}
function calculator(root, m) {
  const form = el(root, 'div', undefined, null, 'form')
  function field(name, value, max) {
    const input = el(el(form, 'label', name), 'input')
    input.type = 'number'
    input.min = '0'
    input.step = 'any'
    input.value = value
    input.max = max
    input.oninput = update
    return input
  }
  const count = field('数量', 1, 1e7),
    unit = field('单价（元）', m.unit, 1e8),
    discount = m.discount ? field('优惠比例（%）', 0, 100) : null
  const out = el(root, 'output')
  function update() {
    if ([...form.querySelectorAll('input')].some((n) => !n.value || !n.validity.valid) || +count.value <= 0) {
      out.textContent = '请输入有效的数量、单价及优惠比例'
      return
    }
    const amount = count.value * unit.value * (1 - (discount?.value || 0) / 100) * (1 + m.tax / 100)
    out.textContent = '合计  ¥' + amount.toFixed(2) + (m.tax ? '  含税 ' + m.tax + '%' : '')
  }
  update()
}
function tasks(parent, app, key) {
  el(parent, 'small', '记录仅保存在当前浏览器，清除站点数据后无法恢复。')
  const req = indexedDB.open('studio-' + key, 1)
  req.onupgradeneeded = () => req.result.createObjectStore('rows', { autoIncrement: true })
  req.onerror = () => el(parent, 'p', '存储不可用')
  req.onsuccess = () => {
    const db = req.result,
      form = el(parent, 'div', undefined, null, 'form'),
      inputs = app.fields.map((f) => el(el(form, 'label', f), 'input'))
    let editing
    const save = btn(
      form,
      '新增',
      () => {
        const vals = inputs.map((i) => i.value.trim())
        if (vals.some((v) => !v)) return alert('请填写所有字段')
        write((s) => s.put(vals, editing))
      },
      'active',
    )
    function write(fn) {
      const tx = db.transaction('rows', 'readwrite')
      fn(tx.objectStore('rows'))
      tx.oncomplete = () => {
        editing = undefined
        save.textContent = '新增'
        inputs.forEach((i) => (i.value = ''))
        show()
      }
      tx.onabort = () => alert('保存失败')
    }
    const nav = el(parent, 'nav'),
      filter = el(nav, 'input')
    filter.placeholder = '筛选记录'
    filter.oninput = show
    btn(nav, '清除', () => {
      filter.value = ''
      show()
    })
    const table = el(parent, 'table')
    let revision = 0
    function show() {
      const ver = ++revision
      table.replaceChildren()
      const head = el(table, 'tr')
      for (const f of app.fields.concat('操作')) el(head, 'th', f)
      const cursor = db.transaction('rows').objectStore('rows').openCursor()
      cursor.onsuccess = () => {
        const row = cursor.result
        if (!row || ver !== revision) return
        const k = row.key,
          v = row.value
        if (v.join(' ').includes(filter.value)) {
          const tr = el(table, 'tr')
          app.fields.forEach((_, i) => el(tr, 'td', v[i] || '—'))
          const td = el(tr, 'td')
          btn(td, '编辑', () => {
            editing = k
            inputs.forEach((i, j) => (i.value = v[j] || ''))
            save.textContent = '保存'
          })
          btn(td, '删除', () => {
            if (confirm('确定删除？')) write((s) => s.delete(k))
          })
        }
        row.continue()
      }
    }
    show()
  }
}
function timer(root, m) {
  let remaining = m.minutes * 60,
    interval,
    end
  const out = el(root, 'output'),
    nav = el(root, 'nav')
  const update = () =>
    (out.textContent =
      String(Math.floor(remaining / 60)).padStart(2, '0') + ' : ' + String(remaining % 60).padStart(2, '0'))
  const pause = () => {
    clearInterval(interval)
    interval = null
    start.textContent = '开始'
  }
  const start = btn(
    nav,
    '开始',
    () => {
      if (interval) return pause()
      if (!remaining) remaining = m.minutes * 60
      end = Date.now() + remaining * 1000
      start.textContent = '暂停'
      interval = setInterval(() => {
        remaining = Math.max(0, Math.ceil((end - Date.now()) / 1000))
        if (!remaining || !root.isConnected) pause()
        update()
      }, 250)
    },
    'active',
  )
  btn(nav, '重置', () => {
    pause()
    remaining = m.minutes * 60
    update()
  })
  update()
}
export function render(app, key, parent) {
  if (app.header.type === 'source') {
    const cache = 'studio:' + key
    parent.replaceChildren()
    parent.classList.add('generated')
    const frame = el(parent, 'iframe')
    frame.title = app.header.title
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.referrerPolicy = 'no-referrer'
    let started = false
    frame.onload = () => {
      if (started) {
        frame.remove()
        return
      }
      started = true
      const { port1, port2 } = new MessageChannel()
      let storage = {}
      try {
        storage = JSON.parse(localStorage.getItem(cache) || '{}')
      } catch {}
      let writes = 0
      port1.onmessage = ({ data }) => {
        if (!frame.isConnected) return port1.close()
        if (typeof data?.value === 'string' && data.value.length <= 65536 && writes++ < 3000) {
          try {
            localStorage.setItem(cache, data.value)
          } catch {}
        }
        if (typeof data?.selection === 'string' && frame.pick) {
          frame.pick(data.selection.slice(0, 198))
          frame.pick = null
        }
      }
      frame.clearMark = () => port1.postMessage({ clear: true })
      frame.query = (x, y, w, h, cb) => {
        frame.pick = cb
        port1.postMessage({ x, y, w, h })
      }
      // 独立发布页的首个方向键必须送入沙箱。工作台及已获得焦点的表单不抢焦点。
      if (
        parent.classList.contains('public') &&
        document.activeElement === document.body &&
        /\b(?:keydown|keyup|onKeyDown|onKeyUp)\b/.test(app.artifact.js)
      )
        frame.focus({ preventScroll: true })
      frame.contentWindow.postMessage({ ...app.artifact, storage }, '*', [port2])
    }
    frame.src = (window.previewHost || location.origin) + '/frame'
    return
  }
  parent.classList.remove('generated')
  const h = app.header,
    m = app[h.type]
  parent.replaceChildren()
  const head = el(parent, 'div', undefined, null, 'hero')
  head.dataset.part = 'header'
  head.style.textAlign = h.align
  const title = el(head, 'h1', h.title)
  title.style.color = h.color
  title.style.fontSize = h.size + 'px'
  el(head, 'p', h.subtitle)
  if (!m) {
    el(parent, 'div', undefined, null, 'skeleton')
    return
  }
  const root = el(parent, 'div', undefined, null, 'module')
  root.dataset.part = h.type
  root.style.setProperty('--accent', m.color)
  root.style.setProperty('--radius', m.radius + 'px')
  if (h.type === 'gallery') gallery(root, m)
  if (h.type === 'quote') calculator(root, m)
  if (h.type === 'tasks') tasks(root, m, key)
  if (h.type === 'timer') timer(root, m)
  if (h.type === 'page')
    m.sections.forEach((title, i) => el(root, 'article', String(i + 1).padStart(2, '0') + '   ' + title))
}
if (location.pathname.startsWith('/s/')) {
  const key = location.pathname.split('/')[2],
    main = document.querySelector('main')
  main.className = 'product public'
  fetch('/data/' + key)
    .then(async (r) => {
      if (!r.ok) throw Error()
      const d = await r.json()
      document.title = d.header.title
      render(d, key, main)
    })
    .catch(() => (main.textContent = '站点不可用'))
}

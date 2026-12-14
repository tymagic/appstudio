import { el, btn } from '../../runtime.js'
import { names } from '../../agents.mjs'
import { $, money, api, note } from './client.js'
// 选区与项目版本绑定。异步建议返回时重新读取当前工程，禁止用旧选区覆盖新版本。
export function createSelection({ getState, isDirty, isSaving, view, refresh, refreshQuota, hy }) {
  let target
  let selectionRev
  function resetTarget() {
    $('#screen iframe')?.clearMark?.()
    $('#screen')?.classList.remove('picking')
    target = null
    selectionRev = null
    if (getState())
      $('#prompt').placeholder = getState().queue?.tasks.length
        ? '按 Enter 加入队列，Shift + Enter 换行'
        : '描述下一步修改…'
    $('#target').replaceChildren()
    $('#prompt').oninput()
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
    if (
      !getState()?.source ||
      getState().active ||
      getState().draft ||
      isDirty() ||
      isSaving() ||
      getState().queue.continue
    )
      return note('请在生成和保存完成后圈选')
    if (selectionMode) return
    const screen = $('#screen'),
      pid = getState().pid,
      rev = getState().rev,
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
        if (getState().rev !== rev || getState().pid !== pid || getState().active || isDirty()) {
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
          status.textContent = '安全检查中…'
          const job = await api('prepare', { pid, rev, prompt, target })
          if (job.later || job.questions?.length) {
            status.textContent = '请先处理队列或明确可支持的网页修改'
            return
          }
          if (!confirm('提交 ' + items.length + ' 处修改，合并为一个版本，确认提交？')) return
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
      if (!region || getState().rev !== rev) {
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
        const rev = getState().rev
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
            if (!selection || rev !== getState().rev) {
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
                if (rev !== getState().rev) {
                  info.classList.remove('busyHint')
                  info.textContent = '项目已更新，请重新圈选'
                  return
                }
                try {
                  const result = await api('suggest', { pid: getState().pid, rev, target: selection })
                  if (!info.isConnected || target !== selection) return
                  if (rev !== getState().rev) {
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
      selectionRev = getState().rev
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

  return {
    openSelection,
    pick,
    resetTarget,
    get target() {
      return target
    },
    get revision() {
      return selectionRev
    },
  }
}

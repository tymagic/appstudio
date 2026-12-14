// 仅接收父窗口初始化消息，后续存储与圈选通信使用该预览专属的 MessagePort。
import React from 'react'
import { createRoot } from 'react-dom/client'
window.React = React
// sandbox 禁止原生提交，也会阻止浏览器派发 submit。只派发页面内事件，绝不发送表单。
document.addEventListener('click', (event) => {
  const button = event.target.closest?.('button,input[type="submit"]')
  const form = button?.form
  if (!form || button.type !== 'submit' || button.matches(':disabled') || event.defaultPrevented) return
  event.preventDefault()
  if (!form.noValidate && !button.formNoValidate && !form.reportValidity()) return
  form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: button }))
})
window.addEventListener(
  'message',
  (e) => {
    if (e.source !== parent || parent === window || !e.ports[0]) return
    const port = e.ports[0],
      { js, css, storage } = e.data
    let data = Object.assign(Object.create(null), storage)
    function persist() {
      const value = JSON.stringify(data)
      if (value.length > 65536) throw Error('本地数据超额')
      port.postMessage({ value })
    }
    Object.defineProperty(window, 'localStorage', {
      value: {
        getItem: (k) => data[k] ?? null,
        setItem(k, v) {
          data[k] = String(v)
          persist()
        },
        removeItem(k) {
          delete data[k]
          persist()
        },
        clear() {
          data = Object.create(null)
          persist()
        },
        key: (i) => Object.keys(data)[i] ?? null,
        get length() {
          return Object.keys(data).length
        },
      },
    })
    port.onmessage = ({ data: p }) => {
      const { x, y, w, h } = p
      if (p.clear) {
        document.querySelector('[data-studio-mark]')?.remove()
        return
      }
      const click = w < 5 && h < 5
      const nodes = new Set()
      for (let i = 0; i < 7; i++)
        for (let j = 0; j < 7; j++) {
          const n = document.elementFromPoint(x + (w * (i + 0.5)) / 7, y + (h * (j + 0.5)) / 7)
          if (!n || !n.closest('#root')) continue
          nodes.add(n.closest('button,a,input,textarea,select,[role=button]') || n)
        }
      const matches = [...nodes]
        .map((n) => {
          const r = n.getBoundingClientRect()
          const overlap =
            Math.max(0, Math.min(x + w, r.right) - Math.max(x, r.left)) *
            Math.max(0, Math.min(y + h, r.bottom) - Math.max(y, r.top))
          return { n, r, score: overlap / Math.max(1, r.width * r.height) }
        })
        .sort((a, b) => b.score - a.score)
      if (!matches.length) {
        port.postMessage({ selection: '' })
        return
      }
      const tags = matches.slice(0, 6).map(({ n }) => {
        const parent = n.parentElement?.closest('[class],section,form,nav,header,footer')
        const ident = (v) => v?.tagName + (v?.classList[0] ? '.' + v.classList[0].slice(0, 22) : '')
        const index = Array.from(n.parentElement.children).indexOf(n) + 1
        return (parent ? ident(parent) + '>' : '') + ident(n) + ':' + index
      })
      const r = click ? matches[0].r : { left: x, top: y, width: w, height: h }
      port.postMessage({
        selection: (
          '选区 ' +
          [r.left, r.top, r.width, r.height].map(Math.round).join(',') +
          ' / ' +
          innerWidth +
          '×' +
          innerHeight +
          ' ' +
          [...new Set(tags)].join(' | ')
        ).slice(0, 198),
      })
    }
    const sheet = document.createElement('style')
    sheet.textContent = css
    document.head.append(sheet)
    window.__mount = (Component) =>
      createRoot(document.getElementById('root')).render(React.createElement(Component))
    const code = document.createElement('script')
    code.textContent = '(()=>{"use strict";\n' + js + '\n;window.__mount(App)})()'
    document.body.append(code)
  },
  { once: true },
)

import { el, btn } from '../../runtime.js'
import { $, api, describe } from './client.js'
// 渲染缓存限定在当前工作台实例，队列真值由服务端返回。
export function createQueuePanel({ refresh, hasTarget }) {
  let queueKey = ''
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
              ? '等待确认执行'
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
    if (!hasTarget())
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
              ? '已更新需求，确认后开始生成。'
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
          el(card, 'b', '产品经理 · 请确认本轮需求')
          el(card, 'p', '将使用最新源码和已确认的需求调用腾讯云 TokenHub，可能产生费用。请勿提交敏感信息。')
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
  return drawQueue
}

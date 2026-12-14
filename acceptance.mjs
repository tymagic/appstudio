// 规划、历史任务和浏览器共用同一动作协议。只传递纯文本名称，不接受定位器。
export function parseActions(path) {
  if (typeof path !== 'string') return null
  const actions = []
  for (const item of path.split('>')) {
    const text = item.trim()
    if (!text || text.length > 40 || /[\r\n|]/.test(text)) return null
    // 方向输入是封闭枚举，模型不能指定任意快捷键或选择器。
    const motion = /^(按键?|滑动)[:：](?:向|Arrow)?(上|下|左|右|Up|Down|Left|Right)(?:键)?$/.exec(text)
    if (motion) {
      const direction = { 上: 'Up', 下: 'Down', 左: 'Left', 右: 'Right' }[motion[2]] || motion[2]
      actions.push({ kind: motion[1] === '滑动' ? '滑动' : '按键', name: direction, text })
      continue
    }
    if (/^(按键?|滑动)[:：]/.test(text)) return null
    const field = /^(填写|选择)[:：](.+)$/.exec(text)
    if (field) {
      const parts = field[2].split(/[=＝]/).map((x) => x.trim())
      if (parts.length !== 2 || !parts[0] || !parts[1]) return null
      actions.push({ kind: field[1], name: parts[0], value: parts[1], text })
    } else {
      const name = text.replace(/^点击[:：]/, '').trim()
      if (!name || /^(填写|选择)[:：]/.test(text)) return null
      actions.push({ kind: '点击', name, text })
    }
  }
  return ['点击', '按键', '滑动'].includes(actions.at(-1)?.kind) ? actions : null
}

// 只有模型假设的首屏入口可以重新定位。需求点名的按钮、确认操作、授权等必须实际执行。
export function mayStartInForm(check, prompt, files) {
  if (!check || check.length !== 2) return false
  const actions = parseActions(check[0])
  if (!actions || actions.length < 3 || actions[0].kind !== '点击') return false
  const entry = actions[0].name
  return (
    /^(?:新建|打开|进入|开始填写|前往).+/.test(entry) &&
    !prompt?.includes(entry) &&
    !Object.values(files).some((code) => code.includes(entry)) &&
    actions.at(-1).kind === '点击' &&
    actions.slice(1, -1).every((a) => ['填写', '选择'].includes(a.kind))
  )
}

// 只处理快照副本。移除旧构建产物，调用方须在隔离环境重新编译后才能公开。
export function prepareTemplateSnapshot(
  { title: titleInput, prompt: promptInput },
  source,
  onMasked = () => {},
) {
  let masked = 0
  function mask(value) {
    return value.replace(
      /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?<!\d)(?:(?:\+?86[ -]?)?1[3-9]\d[ -]?\d{4}[ -]?\d{4}|\d{17}[\dX])(?!\d)/gi,
      (m) => {
        masked++
        return m.includes('@')
          ? 'demo@example.invalid'
          : m.length === 18
            ? '000000000000000000'
            : '10000000000'
      },
    )
  }
  const title = mask(titleInput.trim()).slice(0, 36),
    prompt = mask(promptInput.trim())
  const base = JSON.parse(source)
  delete base.artifact
  const copy = JSON.parse(JSON.stringify(base), (_, v) => (typeof v === 'string' ? mask(v) : v))
  onMasked(masked ? '已替换 ' + masked + ' 处敏感信息' : '未匹配到常见个人标识')
  const sensitive =
    /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:AKID|sk-)[a-z0-9_-]{12,}|Bearer\s+[a-z0-9._-]{10,}|(?:api[_-]?key|password|secret[_-]?key|access[_-]?token|密码|密钥)["']?\s*[:=]\s*["']?[^\s,;]{5,}/i
  const inspectValue = (value) => {
    if (value && typeof value === 'object')
      for (const [k, v] of Object.entries(value)) {
        inspectValue(k)
        inspectValue(v)
      }
    else if (typeof value === 'string' && sensitive.test(value)) throw Error('模板包含疑似凭据，请移除后重试')
  }
  // 在脱敏前检查凭据，避免替换邮箱等内容后掩盖凭据特征。
  inspectValue([titleInput, promptInput, base])
  if (prompt.length > 1200) throw Error('名称或提示词无效')
  return { title, prompt, copy, masked }
}

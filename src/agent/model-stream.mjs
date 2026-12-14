import { MAX_SOURCE_LENGTH } from '../../project-contract.mjs'
// 网络分块可能落在字符或事件中间。结束标记与有效用量回执缺一不可。
export async function streamModel({ model, apiKey, url, signal, messages, delta, maxTokens = 14500 }) {
  const r = await fetch(url + '/chat/completions', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(195000)]),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
    body: JSON.stringify({
      model,
      stream: true,
      stream_options: { include_usage: true },
      thinking: { type: 'disabled' },
      max_tokens: maxTokens,
      messages,
    }),
  })
  if (!r.ok) throw Error('模型请求失败 ' + r.status)
  let buf = '',
    usage,
    truncated = false,
    finished = false,
    size = 0
  for await (const piece of r.body.pipeThrough(new TextDecoderStream())) {
    buf += piece
    const lines = buf.split('\n')
    buf = lines.pop()
    for (const line of lines) {
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '[DONE]') {
        finished = true
        continue
      }
      const j = JSON.parse(data),
        choice = j.choices?.[0]
      if (j.usage) usage = j.usage
      if (choice?.finish_reason === 'length') truncated = true
      const t = choice?.delta?.content
      if (t) {
        size += t.length
        if (size > MAX_SOURCE_LENGTH) throw Error('生成文件过大')
        delta(t)
      }
    }
  }
  if (
    !finished ||
    !Number.isSafeInteger(usage?.prompt_tokens) ||
    !Number.isSafeInteger(usage?.completion_tokens) ||
    usage.prompt_tokens < 1 ||
    usage.completion_tokens < 1
  )
    throw Error('模型回执不完整，保留费用预留')
  return { ...usage, truncated }
}

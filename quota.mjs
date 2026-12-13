// 额度水位只使用云端明确返回的计量值，查询失败不回退到本地估算。
import { createHash, createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
export function parseQuota(data) {
  if (data?.QuotaStatus !== 'active' || !Array.isArray(data.QuotaSet) || data.QuotaSet.length !== 1)
    return null
  const q = data.QuotaSet[0]
  if (q?.Status !== 1 || q.CycleUnit !== 'lifetime') return null
  const integer = (v) =>
    (typeof v === 'string' || typeof v === 'number') && /^\d+$/.test(v) && Number.isSafeInteger(Number(v))
  if (!integer(q.CycleCredits) || !integer(q.CycleUsed)) return null
  const total = Number(q.CycleCredits),
    used = Number(q.CycleUsed)
  // A reported zero can be an unreported counter. Never imply full availability.
  if (!total || !used || used > total) return null
  return { total, used, remaining: total - used }
}
export async function query(env = JSON.parse(readFileSync('/run/secrets/tokenhub-reader.json', 'utf8'))) {
  const host = 'tokenhub.tencentcloudapi.com',
    action = 'DescribeApiKey'
  const data = { Platform: 'maas', ApiKeyId: env.ApiKeyId }
  if (!env.ApiKeyId) return null
  const hash = (x) => createHash('sha256').update(x).digest('hex')
  const mac = (k, v) => createHmac('sha256', k).update(v).digest()
  const c = env.TENCENTCLOUD_SECRET_ID,
    k = env.TENCENTCLOUD_SECRET_KEY
  if (!c || !k) throw Error('Missing CAM credentials')
  const ts = Math.floor(Date.now() / 1000),
    date = new Date(ts * 1000).toISOString().slice(0, 10)
  const body = JSON.stringify(data),
    type = 'application/json; charset=utf-8'
  const canon = [
    'POST',
    '/',
    '',
    'content-type:' + type + '\nhost:' + host + '\n',
    'content-type;host',
    hash(body),
  ].join('\n')
  const scope = date + '/tokenhub/tc3_request',
    values = ['TC3-HMAC-SHA256', ts, scope, hash(canon)].join('\n')
  const signature = mac(mac(mac(mac('TC3' + k, date), 'tokenhub'), 'tc3_request'), values).toString('hex')
  const headers = {
    'Content-Type': type,
    'X-TC-Action': action,
    'X-TC-Timestamp': String(ts),
    'X-TC-Region': 'ap-guangzhou',
    'X-TC-Version': '2026-03-22',
    Authorization:
      'TC3-HMAC-SHA256 Credential=' +
      c +
      '/' +
      scope +
      ', SignedHeaders=content-type;host, Signature=' +
      signature,
  }
  if (env.TENCENTCLOUD_SECURITY_TOKEN) headers['X-TC-Token'] = env.TENCENTCLOUD_SECURITY_TOKEN
  const response = await fetch('https://' + host, {
    method: 'POST',
    headers,
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(3000),
  })
  const result = (await response.json()).Response
  return response.ok ? parseQuota(result) : null
}
// 并发请求共享一次查询；包括失败在内的结果缓存 30 秒，避免故障时反复请求云端。
export function quotaReader(load = query) {
  let until = 0,
    cached = null,
    pending
  return async () => {
    if (Date.now() < until) return cached
    if (!pending)
      pending = Promise.resolve()
        .then(load)
        .catch(() => null)
        .then((value) => {
          cached = value
          until = Date.now() + 30000
          pending = null
          return cached
        })
    return pending
  }
}

// 探测地址只能来自服务端配置，不接受请求传入的任意 URL。
import { setTimeout as waitForProbe } from 'node:timers/promises'
import { createHash } from 'node:crypto'
export function createProbes({ edge, ip, publicPort, check }) {
  const probeCountries = ['SG', 'DE', 'US', 'AU']
  const probeBase = 'https://api.globalping.io/v1/measurements'
  if (edge && !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/i.test(edge))
    throw Error('EDGE_ORIGIN 必须是 HTTPS 独立站点域名')
  const digest = (s) => createHash('sha256').update(s).digest('hex')
  // 加速地址可访问并不代表缓存版本正确，须核对资源内容后再展示链接。
  async function checkEdge(pid, snapshot) {
    if (!edge) return { status: 'skipped', message: '未配置 EdgeOne 域名，使用源站' }
    try {
      const options = { signal: AbortSignal.timeout(8000), redirect: 'error' }
      const url = edge + '/s/' + pid
      const [page, data, js, css] = await Promise.all(
        [url, edge + '/data/' + pid, edge + '/runtime.js', edge + '/style.css'].map((u) => fetch(u, options)),
      )
      if (![page, data, js, css].every((r) => r.ok) || digest(await data.text()) !== digest(snapshot))
        throw Error()
      return { url, status: 'ready', message: '已校验 HTTPS 页面、资源和发布版本' }
    } catch {
      return { status: 'error', message: 'CDN 回源或版本校验失败，使用源站' }
    }
  }
  async function checkRegions(pid, res, useEdge) {
    const path = '/s/' + pid
    const signal = AbortSignal.timeout(24000)
    const request = async (suffix, options = {}) => {
      const r = await fetch(probeBase + suffix, {
        ...options,
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'AppStudio/1.0' },
        signal,
        redirect: 'error',
      })
      if (!r.ok) throw Error(r.status === 429 ? '检测服务限流，请稍后重试' : '地区检测暂不可用')
      return r.json()
    }
    const record = await request('', {
      method: 'POST',
      body: JSON.stringify({
        type: 'http',
        target: useEdge ? new URL(edge).hostname : ip,
        locations: probeCountries.map((country) => ({ country, limit: 1 })),
        limit: 4,
        inProgressUpdates: true,
        measurementOptions: {
          protocol: useEdge ? 'HTTPS' : 'HTTP',
          port: useEdge ? 443 : publicPort,
          request: { method: 'GET', path },
        },
      }),
    })
    check(/^[a-zA-Z0-9_-]{1,100}$/.test(record.id), '地区检测暂不可用')
    for (let i = 0; i < 12; i++) {
      if (res.destroyed) return
      await waitForProbe(i ? 1500 : 900, undefined, { signal })
      const result = await request('/' + record.id)
      const regions = (result.results || [])
        .filter(
          (x) =>
            probeCountries.includes(x.probe?.country) &&
            x.result?.status &&
            x.result.status !== 'in-progress',
        )
        .map((x) => ({
          country: x.probe.country,
          status: x.result.statusCode || 0,
          ms: Number.isFinite(x.result.timings?.total) ? Math.round(x.result.timings.total) : null,
        }))
      res.write(JSON.stringify({ regions }) + '\n')
      if (result.status === 'finished') return res.end(JSON.stringify({ done: true }) + '\n')
    }
    throw Error('地区检测超时')
  }
  return { checkEdge, checkRegions }
}

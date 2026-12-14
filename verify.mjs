// 对不可信工程先检查模块边界，再执行类型检查、编译与隔离浏览器验收。
import http from 'node:http'
import { chromium } from 'playwright-core'
import { shell } from './frame-html.mjs'
import { rmSync } from 'node:fs'
const socket = process.env.CHECK_SOCKET
import { compile, detachedHosts } from './src/verify/compiler.mjs'
import { InteractionMismatch, auditInputs, checkInteraction } from './src/verify/interactions.mjs'
async function verify(files) {
  if (files.preflight) return detachedHosts(files)
  const compiled = compile(files)
  if (compiled.typeFixes) return compiled
  const linux = process.platform === 'linux'
  const binary = linux ? (await import('@sparticuz/chromium')).default : null
  const browser = await chromium.launch({
    executablePath: linux
      ? await binary.executablePath()
      : process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    args: linux
      ? ['--disable-gpu', '--disable-dev-shm-usage', '--no-zygote', '--disable-software-rasterizer']
      : [],
    timeout: 9000,
  })
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      offline: true,
      hasTouch: true,
    })
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message.slice(0, 160)))
    await page.route('**/*', (route) => route.abort())
    async function mount() {
      await page.setContent('<iframe sandbox="allow-scripts" style="width:390px;height:844px"></iframe>')
      await page.evaluate(
        ({ html, compiled }) =>
          new Promise((resolve) => {
            const f = document.querySelector('iframe')
            f.onload = () => {
              const c = new MessageChannel()
              f.contentWindow.postMessage(compiled, '*', [c.port2])
              resolve()
            }
            f.srcdoc = html
          }),
        { html: shell(), compiled },
      )
      const frame = page.frames()[1]
      await frame
        .locator('#root > *')
        .first()
        .waitFor({ timeout: 3000 })
        .catch(() => {
          throw Error(errors[0] || 'App 未渲染')
        })
      if (/\b(?:keydown|keyup|onKeyDown|onKeyUp)\b/.test(compiled.js)) await page.locator('iframe').focus()
      return frame
    }
    const frame = await mount()
    if (files.steps?.length) {
      for (const [action, text] of files.steps) {
        const el = frame.getByText(text, { exact: action !== 'prefix' }).first()
        if (action === 'see') await el.waitFor({ timeout: 1900 })
        else await el.click({ timeout: 1900 })
      }
    } else {
      try {
        await checkInteraction(frame, files, compiled)
      } catch (err) {
        // 只豁免自动操作或断言不匹配。页面异常、空白输出以及验证器故障仍然阻断交付。
        if (err instanceof InteractionMismatch) compiled.interactionWarning = err.message.slice(0, 500)
        else if (err.name === 'TimeoutError') compiled.interactionWarning = '等待页面控件超时'
        else if (/strict mode violation/.test(err.message))
          compiled.interactionWarning = '无法唯一定位页面控件'
        else throw err
      }
    }
    await page.waitForTimeout(200)
    if (errors.length) throw Error(errors[0])
    if (
      !(await frame.locator('#root').innerText({ timeout: 1200 })) &&
      !(await frame.locator('canvas,svg').count())
    )
      throw Error('页面为空')
    // 副路径在新 iframe 验证，主路径点击或重置不能替它制造成功结果。
    if (
      !files.steps &&
      (files.inputs?.length ||
        Object.values(files).some(
          (src) => typeof src === 'string' && /方向键|箭头键|滑动|滑屏|轻扫|左右滑/.test(src),
        ))
    ) {
      try {
        const results = await auditInputs(await mount(), files.inputs || [])
        if (results) {
          compiled.inputResults = results
          const missing = results.filter((x) => !x.changed).map((x) => x.kind)
          if (missing.length)
            compiled.interactionWarning = [missing.join('、') + '未改变交互区域', compiled.interactionWarning]
              .filter(Boolean)
              .join(' · ')
        }
      } catch (error) {
        if (!(error instanceof InteractionMismatch) && error.name !== 'TimeoutError') throw error
        compiled.interactionWarning ||=
          error instanceof InteractionMismatch ? error.message : '未能完成输入方式复验'
      }
      if (errors.length) throw Error(errors[0])
    }
    return compiled
  } finally {
    await browser.close()
  }
}
if (socket) {
  rmSync(socket, { force: true })
  let busy = false
  http
    .createServer(async (req, res) => {
      if (busy) {
        res.writeHead(429)
        return res.end('{}')
      }
      busy = true
      const timer = setTimeout(() => process.exit(1), 24000)
      try {
        let raw = ''
        req.setEncoding('utf8')
        for await (const c of req) {
          raw += c
          if (raw.length > 90000) throw Error('请求过大')
        }
        res.end(JSON.stringify(await verify(JSON.parse(raw))))
      } catch (err) {
        res.end(JSON.stringify({ error: err.message.slice(0, 600) }))
      } finally {
        clearTimeout(timer)
        busy = false
      }
    })
    .listen(socket)
} else {
  try {
    // Windows 管道的大输入可能分块到达，不能同步等待发送端关闭。
    process.stdin.setEncoding('utf8')
    let raw = ''
    for await (const chunk of process.stdin) raw += chunk
    console.log(JSON.stringify(await verify(JSON.parse(raw))))
  } catch (e) {
    console.log(JSON.stringify({ error: e.message }))
  }
}

// 构建模板库时先验证源码和关键交互，全部通过后再写入预置快照。
import { desktop, pcTemplate } from './pc.mjs'
import { cases, template, persist } from './h5.mjs'
import { buildApp } from './check.mjs'
import { shell } from './frame-html.mjs'
import { chromium } from 'playwright-core'
import { writeFileSync } from 'node:fs'
const out = []
const b = await chromium.launch({
  executablePath: process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
})
try {
  for (const item of [...desktop, ...cases]) {
    const pc = desktop.includes(item)
    const { id, title, prompt, files, header, steps } = pc ? pcTemplate(item, persist) : template(item)
    const artifact = await buildApp(files, null, false, steps)
    const page = await b.newPage({
      viewport: { width: pc ? 1120 : 400, height: 800 },
      deviceScaleFactor: pc ? 1 : 2,
    })
    await page.setContent(
      '<body style="margin:0"><iframe sandbox="allow-scripts" style="border:0;width:100%;height:100vh"></iframe>',
    )
    await page.evaluate(
      ({ html, artifact }) =>
        new Promise((resolve) => {
          const f = document.querySelector('iframe')
          f.onload = () => {
            const c = new MessageChannel()
            f.contentWindow.postMessage(artifact, '*', [c.port2])
            resolve()
          }
          f.srcdoc = html
        }),
      { html: shell(), artifact },
    )
    const frame = page.frames()[1]
    await frame.locator('article').first().waitFor({ timeout: 5000 })
    await frame.evaluate(() =>
      document.fonts.ready.then(
        () =>
          new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))),
      ),
    )
    let image
    for (let i = 0; i < 4; i++) {
      await page.waitForTimeout(200)
      image = await page.screenshot({
        type: 'jpeg',
        quality: 90,
        clip: { x: 0, y: 0, width: pc ? 1120 : 400, height: pc ? 678 : 242 },
      })
      if (image.length > 10000) break
    }
    if (image.length <= 10000) throw Error('Empty cover ' + id)
    writeFileSync('assets/' + id + '.jpg', image)
    await page.setViewportSize({ width: 320, height: 720 })
    if (!(await frame.evaluate(() => document.documentElement.scrollWidth <= innerWidth)))
      throw Error(title + ' overflow')
    await page.close()
    out.push({
      id,
      title,
      prompt,
      group: pc ? 'PC 网页' : 'Web H5',
      cover: '/assets/' + id + '.jpg',
      source: JSON.stringify({ header, files, artifact }),
    })
    console.log('PASS', title)
  }
  writeFileSync('dist/h5.json', JSON.stringify(out))
} finally {
  await b.close()
}

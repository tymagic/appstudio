import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

// Map only first-party scripts. Never save page content, user applications or secrets.
export async function start(page) {
  if (process.env.NODE_V8_COVERAGE) await page.coverage.startJSCoverage({ resetOnNavigation: false })
}
export async function finish(page) {
  const dir = process.env.NODE_V8_COVERAGE
  if (!dir) return
  const result = []
  for (const { url, functions } of await page.coverage.stopJSCoverage()) {
    if (!/^http:\/\/127\.0\.0\.1:\d+\/(app\.js|agents\.mjs|runtime\.js|src\/web\/[\w-]+\.js)$/.test(url))
      continue
    result.push({ url: pathToFileURL(join(process.cwd(), new URL(url).pathname.slice(1))).href, functions })
  }
  writeFileSync(join(dir, 'coverage-' + randomUUID() + '.json'), JSON.stringify({ result }))
}

// Chromium discards function counters when the previous document is collected.
// Flush each document before a reload, including the old project's editor.
export async function checkpoint(page) {
  if (!process.env.NODE_V8_COVERAGE) return
  await finish(page)
  await start(page)
}

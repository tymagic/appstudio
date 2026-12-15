// 移动源码或测试文件时，README 里的跳转也必须一起更新。
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

for (const file of [
  'README.md',
  'CONTRIBUTING.md',
  'ROLE-PROMPTS.md',
  'OPERATIONS.md',
  'production/README.md',
  'production/agent-routing.md',
]) {
  test(file + ' 的本地文档、源码和截图链接均可解析', () => {
    const text = readFileSync(file, 'utf8')
    for (const [, href] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(?:https?:|#|mailto:)/.test(href)) continue
      const local = resolve(dirname(file), decodeURIComponent(href.split('#')[0]))
      assert.ok(existsSync(local), '失效链接 ' + href)
    }
  })
}

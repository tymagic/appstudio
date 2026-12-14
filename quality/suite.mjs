// 共享固定端口的集成场景必须串行执行，避免多个服务同时绑定测试端口。
import { readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
const env = { ...process.env, NODE_OPTIONS: '--import=' + pathToFileURL('quality/snapshot.mjs').href }
for (const test of [
  ...readdirSync('tests/unit')
    .filter((name) => name.endsWith('.test.mjs'))
    .sort()
    .map((name) => 'tests/unit/' + name),
  'tests/unit/errors.mjs',
  'tests/integration/studio.mjs',
  'tests/integration/hunyuan.mjs',
  'tests/integration/generation.mjs',
  'tests/integration/queue.mjs',
  'tests/e2e/workbench.cjs',
]) {
  // 生成回归会多次启动独立编译器和浏览器。该超时只作用于测试整组，单次沙箱时限不变。
  const timeout = test.endsWith('/generation.mjs') ? 600000 : 210000
  const started = Date.now()
  console.log('[check] ' + test)
  const result = spawnSync(process.execPath, [test], { env, stdio: 'inherit', timeout })
  const elapsed = ((Date.now() - started) / 1000).toFixed(1) + 's'
  if (result.status !== 0) {
    const reason = result.error?.code ?? result.signal ?? 'exit ' + result.status
    throw Error(test + ' failed after ' + elapsed + ' (' + reason + ')')
  }
  console.log('[pass] ' + test + ' ' + elapsed)
}

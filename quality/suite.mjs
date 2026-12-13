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
  const result = spawnSync(process.execPath, [test], { env, stdio: 'inherit', timeout: 210000 })
  if (result.status !== 0) throw Error(test + ' failed')
}

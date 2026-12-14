// 从两个镜像的入口递归检查本地静态导入，避免新增模块只在开发机存在。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { posix } from 'node:path'
const read = (file) => readFileSync(file, 'utf8')
const allowed = new Set(
  read('.dockerignore')
    .split(/\r?\n/)
    .filter((line) => line.startsWith('!'))
    .map((line) => line.slice(1)),
)
for (const [dockerfile, entry] of [
  ['Dockerfile', 'server.mjs'],
  ['Dockerfile', 'app.js'],
  ['Dockerfile.verify', 'verify.mjs'],
]) {
  test(entry + ' 的本地依赖均已加入镜像和部署包', () => {
    const files = new Set([entry])
    const copied = new Set(
      read(dockerfile)
        .split(/\r?\n/)
        .filter((line) => line.startsWith('COPY '))
        .flatMap((line) => line.split(/\s+/).slice(1, -1)),
    )
    const archive = read('infra/deploy.ps1')
      .split(/\r?\n/)
      .find((line) => line.includes('tar.exe -cf release.tar'))
      .trim()
      .split(/\s+/)
    const manifest = read('infra/main.tf')
    for (const file of files) {
      const nested = file.startsWith('src/')
      const directory = posix.dirname(file) + '/'
      assert(
        allowed.has(file) || (nested && allowed.has(directory + '*' + posix.extname(file))),
        '检查 .dockerignore 中的 ' + file,
      )
      assert(copied.has(file) || (nested && copied.has(directory)), dockerfile + ' 缺少 ' + file)
      assert(archive.includes(nested ? 'src' : file), '部署包缺少 ' + file)
      assert(manifest.includes(nested ? '"src/**"' : '"' + file + '"'), 'Terraform 未跟踪 ' + file)
      if (entry === 'app.js' && nested) {
        assert(file.startsWith('src/web/'), '浏览器不能引用服务端模块 ' + file)
        assert(read('server.mjs').includes("'" + file + "'"), '静态资源未注册 ' + file)
      }
      for (const [, relative] of read(file).matchAll(
        /(?:from\s+|^import\s+)['"](\.\.?\/[^'"]+\.m?js)['"]/gm,
      )) {
        files.add(posix.join(posix.dirname(file), relative))
      }
    }
    assert(files.size > 1)
  })
}

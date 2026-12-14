// 工作台仅负责提交候选文件，编译和浏览器执行交给隔离验证进程。
import http from 'node:http'
import { spawn } from 'node:child_process'
export function validateFiles(files) {
  const names = Object.keys(files || {})
  if (
    !names.includes('App.tsx') ||
    !names.includes('style.css') ||
    names.length > 10 ||
    names.some(
      (n) =>
        (n !== 'style.css' && !/^[A-Za-z][A-Za-z0-9_]{0,35}\.tsx?$/.test(n)) || typeof files[n] !== 'string',
    ) ||
    Object.values(files).join('').length > 45000
  )
    throw Error('工程文件错误')
}
// 离线回归和预制模板仍使用严格断言，线上生成只把交互偏差带回工作台。
export function buildApp(files, smoke = null, autoRepair = false, steps = null, onCorrection) {
  validateFiles(files)
  return runChecks({ ...files }, smoke, autoRepair, steps, onCorrection).then((artifact) => {
    if (artifact.interactionWarning) throw Error('构建失败 · ' + artifact.interactionWarning)
    return artifact
  })
}
export function buildForDelivery(files, smoke, onCorrection, { autoRepair = true } = {}) {
  validateFiles(files)
  return runChecks({ ...files }, smoke, autoRepair, null, onCorrection)
}
// 验证器只可修正既有文件；每次类型修正后重新检查，限制循环次数以免无限重试。
async function runChecks(files, smoke, autoRepair, steps, onCorrection) {
  const correctedFiles = {}
  for (let i = 0; i < 4; i++) {
    const result = await verifyOnce(files, smoke, autoRepair, steps)
    if (!result.typeFixes) return Object.keys(correctedFiles).length ? { ...result, correctedFiles } : result
    if (!autoRepair || i === 3) throw Error('构建失败 · 本地类型修复未收敛')
    for (const [file, code] of Object.entries(result.typeFixes)) {
      if (!Object.hasOwn(files, file) || typeof code !== 'string' || files[file] === code)
        throw Error('构建失败 · 无效的类型修复')
      onCorrection?.({ file, before: files[file], code, fixKind: result.fixKind || 'React 类型引用' })
      files[file] = correctedFiles[file] = code
    }
  }
}
function verifyOnce(files, smoke, autoRepair, steps) {
  validateFiles(files)
  files = { ...files, smoke, autoRepair, steps }
  return new Promise((resolve, reject) => {
    const fail = () => reject(Error('验证容器繁忙或超时，已保留原版本'))
    function finish(raw) {
      try {
        const obj = JSON.parse(raw)
        if (obj.error) return reject(Error('构建失败 · ' + obj.error.slice(0, 600)))
        if (autoRepair && obj.typeFixes) return resolve(obj)
        if (!obj.js || !obj.css) return fail()
        resolve(obj)
      } catch {
        fail()
      }
    }
    if (process.env.CHECK_SOCKET) {
      const req = http.request(
        {
          socketPath: process.env.CHECK_SOCKET,
          method: 'POST',
          path: '/',
          signal: AbortSignal.timeout(28000),
        },
        (r) => {
          let raw = ''
          r.setEncoding('utf8')
          r.on('data', (c) => (raw += c))
          r.on('end', () => finish(raw))
          r.on('error', fail)
        },
      )
      req.on('error', fail)
      req.end(JSON.stringify(files))
    } else if (process.platform === 'win32' && process.env.BIND !== '0.0.0.0') {
      const c = spawn(process.execPath, ['verify.mjs'], {
        timeout: 26000,
        env: { SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, PATH: process.env.PATH },
      })
      let raw = ''
      c.stdout.setEncoding('utf8')
      c.stdout.on('data', (v) => (raw += v))
      c.on('exit', () => finish(raw))
      c.on('error', fail)
      c.stdin.end(JSON.stringify(files))
    } else fail()
  })
}

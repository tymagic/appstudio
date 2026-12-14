// 工作台仅负责提交候选文件，编译和浏览器执行交给隔离验证进程。
import http from 'node:http'
import { spawn } from 'node:child_process'
import { validateFiles, MAX_SOURCE_LENGTH } from './project-contract.mjs'
export { validateFiles }
// 仅对生成候选和失败任务副本进行预检。手动保存与发布继续严格验证，不改用户源码。
export async function inspectGenerated(files, paths = []) {
  validateFiles(files)
  const { detached, rewrites = {} } = await verifyOnce(files, null, false, null, undefined, { paths })
  const changes = Object.entries(rewrites).map(([file, code]) => ({ file, code }))
  if (changes.length) {
    validateChanges(files, changes)
    Object.assign(files, rewrites)
  }
  if (
    !Array.isArray(detached) ||
    detached.some((n) => !Object.hasOwn(files, n) || n === 'App.tsx' || n === 'style.css')
  )
    throw Error('工程文件错误')
  return detached
}
// 本地修正与模型补丁共享同一道提交检查，必须先验证整批输出，再通知编辑器或写日志。
export function validateChanges(files, changes) {
  const next = { ...files }
  for (const { file, code } of changes) {
    if (!Object.hasOwn(files, file) || typeof code !== 'string')
      throw Error('无效的修复补丁 · 只能修改已有文件')
    if (code === files[file]) throw Error('无效的修复补丁 · ' + file + ' 没有实际变化')
    next[file] = code
  }
  const empty = Object.keys(next).find((file) => !next[file].trim())
  if (empty) throw Error('无效的修复补丁 · ' + empty + ' 修改后为空，请保留完整模块')
  if (Object.values(next).join('').length > MAX_SOURCE_LENGTH)
    throw Error('无效的修复补丁 · 修改后工程总长度超过 45000 字符')
  return changes
}
// 离线回归和预制模板仍使用严格断言，线上生成只把交互偏差带回工作台。
export function buildApp(files, smoke = null, autoRepair = false, steps = null, onCorrection) {
  validateFiles(files)
  return runChecks({ ...files }, smoke, autoRepair, steps, onCorrection).then((artifact) => {
    if (artifact.interactionWarning) throw Error('构建失败 · ' + artifact.interactionWarning)
    return artifact
  })
}
export function buildForDelivery(files, smoke, onCorrection, { autoRepair = true, inputs = [] } = {}) {
  validateFiles(files)
  return runChecks({ ...files }, smoke, autoRepair, null, onCorrection, inputs)
}
// 验证器只可修正既有文件；每次类型修正后重新检查，限制循环次数以免无限重试。
async function runChecks(files, smoke, autoRepair, steps, onCorrection, inputs = []) {
  const correctedFiles = {}
  const maxPasses = 6
  for (let i = 0; i < maxPasses; i++) {
    const result = await verifyOnce(files, smoke, autoRepair, steps, inputs)
    if (!result.typeFixes) return Object.keys(correctedFiles).length ? { ...result, correctedFiles } : result
    if (!autoRepair || i === maxPasses - 1) throw Error('构建失败 · 本地类型修复未收敛')
    const changes = Object.entries(result.typeFixes).map(([file, code]) => ({
      file,
      code,
      before: files[file],
      fixKind: result.fixKind || 'React 类型引用',
    }))
    try {
      validateChanges(files, changes)
    } catch (error) {
      throw Error('构建失败 · 本地修正未应用 · ' + error.message)
    }
    for (const change of changes) {
      onCorrection?.(change)
      files[change.file] = correctedFiles[change.file] = change.code
    }
  }
}
function verifyOnce(files, smoke, autoRepair, steps, inputs, preflight = false) {
  validateFiles(files)
  files = { ...files, smoke, autoRepair, steps, inputs, ...(preflight ? { preflight } : {}) }
  return new Promise((resolve, reject) => {
    const fail = () => reject(Error('验证容器繁忙或超时，已保留原版本'))
    function finish(raw) {
      try {
        const obj = JSON.parse(raw)
        if (obj.error) return reject(Error('构建失败 · ' + obj.error.slice(0, 600)))
        if (preflight && obj.detached) return resolve(obj)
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
        // 仅传递运行浏览器需要的环境项，避免模型凭据进入验证进程。
        env: {
          SystemRoot: process.env.SystemRoot,
          TEMP: process.env.TEMP,
          TMP: process.env.TMP,
          PATH: process.env.PATH,
          EDGE_PATH: process.env.EDGE_PATH,
        },
      })
      let raw = ''
      c.stdout.setEncoding('utf8')
      c.stdout.on('data', (v) => (raw += v))
      // 等待 stdout 全部读完，避免大工程的 JSON 被截断。
      c.on('close', () => finish(raw))
      c.on('error', fail)
      c.stdin.end(JSON.stringify(files))
    } else fail()
  })
}

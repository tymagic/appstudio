// 生成、补丁、手动保存与隔离编译必须遵循同一份工程约定。
export const ENTRY = 'App.tsx'
export const MAX_SOURCE_LENGTH = 45000
export const moduleName = /^[A-Za-z][A-Za-z0-9_]{0,35}\.tsx?$/
export const blockedGlobals = Object.freeze([
  'fetch',
  'eval',
  'Function',
  'XMLHttpRequest',
  'WebSocket',
  'Worker',
  'navigator',
  'location',
  'opener',
  'parent',
  'postMessage',
  'indexedDB',
  'alert',
  'prompt',
  'confirm',
  'open',
  'cookie',
  'innerHTML',
])
export const projectRules = `宿主负责挂载和注入样式。唯一入口 ${ENTRY} 顶层定义 function App()。直接按 @@App.tsx、@@业务模块.tsx 或 .ts、@@style.css 输出。所有样式合入 style.css，结束后立即停止，不附加说明、README 或资源文件。禁止输出 main.tsx、index.tsx、HTML、包清单、tsconfig 或构建配置，禁止 ReactDOM、createRoot、手动挂载和导入 CSS。按业务职责拆分模块，不限文件数量。工程合计最多 ${MAX_SOURCE_LENGTH} 字符，包含 style.css。模块名不含扩展名最多 36 位，英文开头，仅字母数字下划线，忽略大小写且主名唯一。先从入口设计依赖图，再输出源码。每个业务模块都要从入口直接或间接静态具名导入并使用，写 ./模块名 不带扩展名。禁止循环、反向引用入口、空导入和仅为通过检查的占位引用。交付前逐项核对导入、导出、实际使用和依赖可达性。禁止 while 与 do-while，数组遍历和补齐请用有上界的 for 循环。禁止访问下列浏览器全局接口或属性：${blockedGlobals.join('、')}。`
export function validateFiles(files) {
  const names = Object.keys(files || {})
  if (
    !names.includes(ENTRY) ||
    !names.includes('style.css') ||
    new Set(names.filter((n) => n !== 'style.css').map((n) => n.split('.')[0].toLowerCase())).size !==
      names.length - 1 ||
    names.some((n) => (n !== 'style.css' && !moduleName.test(n)) || typeof files[n] !== 'string') ||
    Object.values(files).join('').length > MAX_SOURCE_LENGTH
  )
    throw Error('工程文件错误')
}

// 模型的虚拟路径只用于解析导入，绝不作为磁盘路径。按首次出现顺序分配稳定、无冲突的编辑器文件名。
export function generatedNames() {
  const paths = new Map()
  const used = new Set(['app'])
  const ignored = new Set()
  function resolve(raw) {
    const path = raw.replace(/^\.\//, '')
    if (
      path.length > 256 ||
      path.split('/').some((p) => !p || p === '..' || p === '.') ||
      /[\\:\0]/.test(path)
    )
      throw Error('工程路径不安全 · 请使用项目内相对路径')
    if (paths.has(path)) return paths.get(path)
    const leaf = path.split('/').at(-1)
    if (/\.css$/i.test(leaf)) {
      paths.set(path, 'style.css')
      return 'style.css'
    }
    const match = /^(.+)\.([jt]sx?)$/i.exec(leaf)
    if (!match || /(?:\.config\.[cm]?[jt]s|\.d\.ts)$/i.test(leaf)) {
      ignored.add(path)
      return null
    }
    const ext = /^(?:jsx?|tsx)$/i.test(match[2]) ? '.tsx' : '.ts'
    let name
    if (/^app$/i.test(match[1]) && ext === '.tsx') {
      if ([...paths.values()].includes(ENTRY)) throw Error('工程入口冲突 · 存在多个 App.tsx')
      name = ENTRY
    } else {
      const clean = match[1].replace(/[^A-Za-z0-9_]+/g, '_')
      const stem = (/^[A-Za-z]/.test(clean) ? clean : 'Module' + clean).slice(0, 36)
      let key = stem
      for (let i = 2; used.has(key.toLowerCase()); i++) {
        const suffix = '_' + i
        key = stem.slice(0, 36 - suffix.length) + suffix
      }
      used.add(key.toLowerCase())
      name = key + ext
    }
    paths.set(path, name)
    return name
  }
  return { resolve, paths, ignored }
}

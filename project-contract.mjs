// 生成、补丁、手动保存与隔离编译必须遵循同一份工程约定。
export const ENTRY = 'App.tsx'
export const MAX_PROJECT_FILES = 16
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
export const projectRules = `宿主负责挂载和注入样式。唯一入口 ${ENTRY} 顶层定义 function App()。禁止输出 main.tsx、index.tsx、HTML、包清单、tsconfig 或构建配置，禁止 ReactDOM、createRoot、手动挂载和导入 CSS。共最多 ${MAX_PROJECT_FILES} 个文件、${MAX_SOURCE_LENGTH} 字符，包含 style.css。模块名不含扩展名最多 36 位，英文开头，仅字母数字下划线，忽略大小写且主名唯一。先从入口设计依赖图，再输出源码。每个业务模块都要从入口直接或间接静态具名导入并使用，写 ./模块名 不带扩展名。禁止循环、反向引用入口、空导入和仅为通过检查的占位引用。交付前逐项核对导入、导出、实际使用和依赖可达性。禁止 while 与 do-while，数组遍历和补齐请用有上界的 for 循环。禁止访问下列浏览器全局接口或属性：${blockedGlobals.join('、')}。`
export function validateFiles(files) {
  const names = Object.keys(files || {})
  if (
    !names.includes(ENTRY) ||
    !names.includes('style.css') ||
    names.length > MAX_PROJECT_FILES ||
    new Set(names.filter((n) => n !== 'style.css').map((n) => n.split('.')[0].toLowerCase())).size !==
      names.length - 1 ||
    names.some((n) => (n !== 'style.css' && !moduleName.test(n)) || typeof files[n] !== 'string') ||
    Object.values(files).join('').length > MAX_SOURCE_LENGTH
  )
    throw Error('工程文件错误')
}

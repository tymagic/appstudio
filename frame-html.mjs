// 在独立页面装载预打包运行时。CSP 限制外部请求，脚本内容需要转义结束标签。
import { readFileSync } from 'node:fs'
export const policy =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'"
export function shell() {
  return (
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif}button,input,textarea,select{font:inherit}button{cursor:pointer}</style></head><body><div id="root"></div><script>' +
    readFileSync('dist/frame.js', 'utf8').replace(/<\/script/gi, '<\\/script') +
    '</script></body></html>'
  )
}

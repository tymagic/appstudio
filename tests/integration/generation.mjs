// 注入确定性模型输出，实际执行编译和浏览器检查，避免仅断言模型文本。
import assert from 'node:assert/strict'
import { beforeRepeatedEntry, validatePlan, normalizeStep, engineer, requestData } from '../../engine.mjs'
import { buildApp, buildForDelivery } from '../../check.mjs'
const files = (s) => ({ 'App.tsx': s, 'style.css': 'button{padding:12px}' })
for (const src of [
  'fetch("/api")',
  'import React from "react-dom"',
  'const a:number="oops";function App(){return <div>x</div>}',
  'function App(){return <button onClick={()=>{throw Error("broken")}}>test</button>}',
]) {
  await assert.rejects(buildApp(files(src)), /构建失败/)
}
await assert.rejects(
  buildApp(files('function App(){return <button>Go</button>}'), ['Go', 'Missing']),
  /未出现/,
)
// 同名标题、导航入口和实际提交操作必须区分，不能通过放宽断言绕过必填字段。
const signup = files(`function App(){
  const [open,setOpen]=React.useState(false)
  const [name,setName]=React.useState('')
  const [qty,setQty]=React.useState('')
  const [done,setDone]=React.useState(false)
  return open ? <div>
    <label>接龙昵称<input value={name} onChange={e=>setName(e.target.value)}/></label>
    <button aria-label="减少数量">-</button>
    <label>牛奶数量<input value={qty} onChange={e=>setQty(e.target.value)}/></label>
    <button onClick={()=>setDone(Boolean(name) && qty==='1')}>提交接龙</button>
    {done && <p>接龙成功</p>}
  </div> : <div><h1>社区接龙</h1><button onClick={()=>setOpen(true)}>接龙</button></div>
}`)
const path = '接龙>填写:接龙昵称=测试用户>填写:牛奶数量=1>提交接龙'
assert.equal(validatePlan('接龙\n填写后提交\n@@check ' + path + '|接龙成功'), '填写后提交')
assert.equal(validatePlan('接龙\n填写后提交\n@@check a>b>c>d>e>f>g|完成'), '填写后提交')
assert.equal(validatePlan('接龙\n填写后提交\n@@check a>b>c>d>e>f>g>h>i>j>k>l>m|完成'), '填写后提交')
await buildApp(signup, ['接龙', '接龙成功'])
await buildApp(signup, [path, '接龙成功'])
await assert.rejects(buildApp(signup, ['接龙>提交接龙', '接龙成功']), /未出现/)
await assert.rejects(
  buildApp(files('function App(){return <div><button>保存</button><p>已保存</p></div>}'), ['保存', '已保存']),
  /操作前已存在/,
)
const review = []
const recovered = await engineer({
  resume: { files: signup, smoke: ['接龙>提交接龙', '接龙成功'] },
  signal: new AbortController().signal,
  event(role, text, extra) {
    if (extra?.check) review.push(extra.check)
  },
  emit() {},
  async call() {
    assert.fail('交互未确认不应触发模型调用')
  },
})
assert.deepEqual(review, [])
assert.equal(recovered.interactionPending, true)
assert.equal(recovered.artifact.interactionWarning, undefined)
assert.deepEqual(recovered.files, signup)
console.log('PASS strict assertions, delivery with unconfirmed interaction and no model repair')
let count = 0,
  events = []
const project = await engineer({
  input: requestData('做一个投票器', null, null),
  call: async (m, round, send) => {
    count++
    if (round) {
      const failed = JSON.parse(m.at(-1).content)
      assert(failed.source.includes('fetch('))
      send(
        JSON.stringify([
          {
            old: failed.source,
            new: 'function App(){const [n,inc]=React.useState(0);return <button onClick={()=>inc(n+1)}>Votes {n}</button>}',
          },
        ]),
      )
      return
    }
    const src = round
      ? 'function App(){const [n,inc]=React.useState(0);return <button onClick={()=>inc(n+1)}>Votes {n}</button>}'
      : 'fetch("/api")'
    for (const part of [
      '投票器\n显示票数\n@@check Votes 0|Votes 1\n@@App.',
      'tsx\n' + src + '\n@@style.css\n',
      'button{color:green}',
    ])
      send(part)
  },
  event: (role) => events.push(role),
  emit: () => {},
  signal: new AbortController().signal,
})
assert.equal(count, 2)
assert(events.includes('修复'))
assert(project.artifact.js.includes('createElement'))
console.log('PASS isolation policy, type errors, runtime errors, streamed TSX repair, arbitrary interaction')

assert.deepEqual(normalizeStep(['提交', '状态改变，顶部提示显示保存成功'], '保存成功'), ['提交', '保存成功'])

const mixed = files(`function App(){
 const [msg,setMsg]=React.useState('')
 const [toast,setToast]=React.useState('')
 const [pickup,setPickup]=React.useState(false)
 function validateAddress(){
 if(pickup)return true
 if(!pickup)return '缺少地址'
 return ''
 }
 function submit(){setMsg(validateAddress());const err=validateAddress();if(err){setMsg(err);setToast(err);return};setToast('已下单')}
 return <div><button onClick={submit}>提交</button><button onClick={()=>setPickup(true)}>自取</button><span>{toast}</span></div>
}`)
await assert.rejects(buildApp(mixed), /TS2345/)
const auto = await buildApp(mixed, null, true, [
  ['click', '提交'],
  ['see', '缺少地址'],
  ['click', '自取'],
  ['click', '提交'],
  ['see', '已下单'],
])
assert.equal(auto.corrected, mixed['App.tsx'].replace('return true', "return ''"))
await assert.rejects(
  buildApp(files(mixed['App.tsx'].replace('return true', 'return false')), null, true),
  /TS2345/,
)
console.log('PASS TS2345 local repair, pickup success, delivery validation, ambiguous cases rejected')

const store = files(
  'function App(){const [step,next]=React.useState(0);return <div>{[<button className="productCard" onClick={()=>next(1)}>商品</button>,<button onClick={()=>next(2)}>加入购物车</button>,<button onClick={()=>next(3)}>去结算</button>,<b>确认订单</b>][step]}</div>}',
)
await buildApp(store, ['去结算', '订单确认'], true)
console.log('PASS checkout preconditions')

assert.throws(() => validatePlan('@@blocked'), /超出当前能力/)
assert.throws(() => validatePlan('产品\n演示\n@@check 无验收目标'), /规划格式/)
assert.equal(validatePlan('产品\n浏览商品并下单\n@@check 提交|已保存'), '浏览商品并下单')

const parts = {
  'App.tsx': "import {Counter} from './Counter'\nfunction App(){return <Counter/>}",
  'Counter.tsx':
    "import {next} from './math'\nexport function Counter(){const [n,setN]=React.useState(0);return <button onClick={()=>setN(next(n))}>Count {n}</button>}",
  'math.ts': 'export function next(n:number):number{return n+"1"}',
  'style.css': 'button{color:blue}',
}
let repairs = 0
const multi = await engineer({
  input: requestData('计数器', null, null),
  signal: new AbortController().signal,
  event() {},
  emit() {},
  call: async (m, r, send) => {
    if (r) {
      repairs++
      const issue = JSON.parse(m[1].content)
      assert.match(issue.diagnostic, /math.ts:1/)
      send(JSON.stringify([{ file: 'math.ts', old: 'n+"1"', new: 'n+1' }]))
    } else {
      const answer = [
        '计数器',
        '点击增加',
        '@@check Count 0|Count 1',
        ...Object.entries(parts).map(([k, v]) => '@@' + k + '\n' + v),
      ].join('\n')
      for (let i = 0; i < answer.length; i += 21) send(answer.slice(i, i + 21))
    }
  },
})
assert.equal(repairs, 1)
assert.deepEqual(Object.keys(multi.files), Object.keys(parts))
assert.match(multi.files['math.ts'], /n\+1/)
for (const bad of [
  "import {x} from 'fs'",
  "import {x} from '../other'",
  "import('./math')",
  "import {x} from './App'",
]) {
  await assert.rejects(buildApp({ ...multi.files, 'math.ts': bad }), /构建失败/)
}
assert.throws(() => buildApp({ ...parts, '../bad.ts': 'x' }), /工程文件错误/)
console.log('PASS strict multi-file streaming, targeted repair, browser interaction and import boundaries')

const uiFiles = {
  'App.tsx': "import {Panel} from './ui'\nfunction App(){return <Panel>标题</Panel>}",
  'ui.tsx':
    "import type { ReactNode } from './types'\nimport type { Id } from './types'\nexport function Panel({children}:{children:ReactNode}){const x:Id=1;return <button>{children}{x}</button>}",
  'types.ts': 'export type Id=number',
  'style.css': 'button{color:blue}',
}
for (const line of [
  "import type { ReactNode } from './types'",
  "import type { ReactNode } from 'react'",
  '',
]) {
  const result = await buildApp({ ...uiFiles, 'ui.tsx': uiFiles['ui.tsx'].replace(/^.+/, line) }, null, true)
  assert.match(result.correctedFiles['ui.tsx'], /React\.ReactNode/)
}
let attempts = []
const bad = { files: files('function App(){return <button>{missingValue}</button>}') }
const resumeRound = () =>
  engineer({
    resume: bad,
    event() {},
    emit() {},
    signal: new AbortController().signal,
    call: async (_, round, send) => {
      attempts.push(round)
      send(JSON.stringify({ invalid: round }))
    },
  })
await assert.rejects(resumeRound(), /补丁格式无效/)
await assert.rejects(resumeRound(), /补丁格式无效/)
const cycle = Array.from({ length: 20 }, (_, i) => i + 1)
assert.deepEqual(attempts, [...cycle, ...cycle])
console.log('PASS TS2305, type-only React import, TS2304 and two fresh 20-repair cycles')

const shim = {
  'App.tsx':
    "import { React } from './ReactShim'\nfunction App(){const [n,inc]=React.useState(0);return <button onClick={()=>inc(n+1)}>Count {n}</button>}",
  'ReactShim.ts': "import * as React from 'react'\nexport { React }",
  'style.css': 'button{color:green}',
}
await buildApp(shim, ['Count 0', 'Count 1'], true)
console.log('PASS React namespace shim resolves offline')

await buildApp(files('function App(){return <p role="alert">Error</p>}'))
await assert.rejects(
  buildApp(files('function App(){return <p role="alert" onClick={()=>alert("x")}>Error</p>}')),
  /构建失败/,
)
console.log('PASS literal ARIA role allowed, dialog call rejected')

import { navigationCheck } from '../../engine.mjs'
const nav = files(
  "function App(){const [page,setPage]=React.useState('start');return <><button onClick={()=>setPage('admin')}>后台管理</button>{page==='admin'&&<h1>后台管理</h1>}</>}",
)
const proposed = ['后台管理', '后台概览已更新']
assert.equal(navigationCheck(proposed, nav, '必须显示后台概览已更新'), proposed)
const navStep = navigationCheck(
  proposed,
  { ...nav, 'status.ts': "function change(){return '后台概览已更新'}" },
  '制作管理网站',
)
assert.equal(navStep[2], 'heading')
await buildApp(nav, navStep, true)
console.log('PASS navigation assertion requires a new matching heading')

// 规划修复不能重写项目、丢失验收目标或额外申请调用次数。
async function planCase(header, answers, rounds) {
  return engineer({
    input: requestData('接龙', null, null),
    event() {},
    emit() {},
    signal: new AbortController().signal,
    async call(messages, round, send) {
      rounds.push(round)
      if (!round) send(header + '\n@@App.tsx\n' + signup['App.tsx'] + '\n@@style.css\n' + signup['style.css'])
      else {
        assert(!messages[1].content.includes('function App'))
        send(answers[round - 1])
      }
    },
  })
}
const planHeader = '接龙\n填写后提交\n@@check ' + path + '|接龙成功'
const malformed = '接龙\n' + '摘要'.repeat(90) + '\n@@check ' + path + '|接龙成功'
// 模拟分块停在 .ts、文件清单、重复与分段输出，确认校正不消耗额外调用。
async function streamedProject(chunks) {
  return engineer({
    input: requestData('接龙', null, null),
    emit() {},
    event(role, text, data) {
      assert.equal(data?.planIssue, undefined)
    },
    signal: new AbortController().signal,
    async call(messages, round, send) {
      assert.equal(round, 0)
      for (const chunk of chunks) send(chunk)
    },
  })
}
const splitSignup = signup['App.tsx'].trim().split('\n')
const repeated = await streamedProject([
  '接龙' +
    '演示'.repeat(30) +
    '\n填写后提交\n@@check ' +
    path +
    '|接龙成功\n@@App.tsx\n@@style.css\n@@App.ts',
  'x\n' + splitSignup[0] + '\n@@App.tsx\n' + splitSignup.slice(1).join('\n'),
  '\n@@style.css\n' + signup['style.css'] + '\n@@style.css\n' + signup['style.css'],
])
assert(repeated.header.title.length <= 36)
assert.equal(repeated.files['App.tsx'], signup['App.tsx'].trim())
assert.equal(repeated.files['style.css'], signup['style.css'])
assert(!repeated.interactionPending)
const untitled = await streamedProject([
  '@@check ' + path + '|接龙成功\n@@App.tsx\n' + signup['App.tsx'] + '\n@@style.css\n' + signup['style.css'],
])
assert(untitled.header.title && !untitled.interactionPending)
console.log('PASS streamed titles, fragmented markers and duplicate modules')
// 宿主负责挂载。附加脚手架不得混入模块，也不能按文件名误删被业务引用的组件。
const hostSource =
  "import { App } from './App'\nimport {createRoot} from 'react-dom/client'\ncreateRoot(document.body).render(<App/>)"
const extraHost = await streamedProject([
  planHeader + '\n@@App.tsx\n' + signup['App.tsx'] + '\n@@style.css\n' + signup['style.css'],
  '\n@@tsconfig.json\n{}\n@@vite.config.ts\nexport default {}\n@@main.tsx\n' + hostSource,
])
assert.deepEqual(extraHost.files, signup)
assert(!extraHost.interactionPending)
const legacyFiles = {
  ...signup,
  'main.tsx': hostSource,
  'App.tsx': signup['App.tsx'] + '\n@@index.html\n<div id="root"></div>',
}
const rerun = await engineer({
  resume: { title: '接龙', files: legacyFiles, smoke: [path, '接龙成功'] },
  event() {},
  emit() {},
  signal: new AbortController().signal,
  call() {
    assert.fail('旧版脚手架应本地排除')
  },
})
assert.deepEqual(rerun.files, signup)
assert(legacyFiles['App.tsx'].includes('@@index.html'))
await assert.rejects(buildApp({ ...signup, 'main.tsx': hostSource }), /只允许静态导入/)
const modules = Array.from({ length: 32 }, (_, i) => (i === 0 ? 'main' : 'Helper' + i))
const wide = await streamedProject([
  '测试\n显示计算结果\n@@App.tsx\n' +
    modules.map((m, i) => 'import {v' + i + "} from './" + m + "'").join('\n') +
    '\nfunction App(){return <div>{' +
    modules.map((m, i) => 'v' + i).join('+') +
    '}</div>}\n' +
    modules.map((m, i) => '@@' + m + '.tsx\nexport const v' + i + '=' + i).join('\n') +
    '\n@@style.css\ndiv{color:red}',
])
assert.equal(Object.keys(wide.files).length, modules.length + 2)
assert(wide.files['main.tsx'])
let graphRounds = 0
await assert.rejects(
  engineer({
    input: requestData('生成接龙', null, null),
    event() {},
    emit() {},
    signal: new AbortController().signal,
    async call(messages, round, send) {
      assert.match(messages[0].content, /唯一入口 App\.tsx/)
      graphRounds++
      if (!round)
        send(
          planHeader +
            '\n@@App.tsx\n' +
            signup['App.tsx'] +
            '\n@@Offer.ts\nexport const fee=0\n@@style.css\n' +
            signup['style.css'],
        )
      else send(JSON.stringify([{ file: 'Offer.ts', old: 'fee=' + (round - 1), new: 'fee=' + round }]))
    },
  }),
  /Offer.ts 未从 App.tsx 引用.*停止重复调用/,
)
assert.equal(graphRounds, 3)
console.log('PASS shared project contract, host-only pruning, live main, 34 files and bounded graph repairs')
const history = [
  ...Object.entries(legacyFiles).map(([file, code]) => ({ role: '执行', file, code })),
  { role: '修复', text: '构建失败 · main.tsx 未从 App.tsx 引用 · 诊断' },
  { role: '修复', file: 'main.tsx', code: 'broken' },
  { role: '修复', file: 'App.tsx', code: 'broken' },
]
assert.deepEqual(beforeRepeatedEntry(history, '构建失败 · main.tsx 未从 App.tsx 引用'), legacyFiles)
assert.equal(beforeRepeatedEntry(history, '构建失败 · Other.ts 未从 App.tsx 引用'), undefined)
const loops = files(
  "function App(){const a=[1,2,3];const b:number[]=[];let i=0;while(i<a.length){b.push(a[i]);i++}while(b.length<4){b.push(4)}return <div>{b.join(',')}</div>}",
)
const quietEvents = []
const single = await engineer({
  resume: {
    title: '补齐',
    files: files(
      'function App(){const out:number[]=[];const SIZE=4;while (out.length < SIZE) out.push(0);return <div>{out.length}</div>}',
    ),
  },
  event(role, text, meta) {
    if (!meta?.silent) quietEvents.push(text)
  },
  emit() {},
  signal: new AbortController().signal,
  call() {
    assert.fail('单语句数组补齐不需要模型')
  },
})
assert.match(single.files['App.tsx'], /迭代次数超限/)
assert(!quietEvents.some((text) => /有界迭代|有界数组迭代|本地规范化/.test(text)))
const bounded = await buildApp(loops, null, true)
assert.equal(bounded.correctedFiles['App.tsx'].match(/迭代次数超限/g).length, 2)
await assert.rejects(buildApp(files('function App(){while(true){} return <div/>}'), null, true), /有界迭代/)
console.log('PASS recover coherent source, bounded array iteration and unbounded loop rejection')
// 附件只能作为边界，两个同名业务组件需要解析到不同的虚拟模块。
const nested = await streamedProject([
  "计数器\n点击增加\n@@check 增加|结果3\n@@src/App.tsx\nimport {Left} from './left/my-card'\nimport {right} from '@/right/my-card.ts'\nimport './App.css'\nfunction App(){return <Left value={right}/>}\n",
  "@@src/left/my-card.tsx\nimport {plus} from '../math/index.ts'\nexport function Left({value}:{value:number}){const [n,set]=React.useState(value);return <div><button onClick={()=>set(plus(n))}>增加</button><p>结果{n}</p></div>}\n",
  '@@src/right/my-card.ts\nexport const right=2\n@@src/math/index.ts\nexport function plus(v:number){return v+1}\n@@src/App.css\np{color:red}\n@@style.css\nbutton{padding:8px}\n@@README.md\n启动命令\n@@public/icon.svg\n<svg/>',
])
assert(!nested.interactionPending)
assert.match(nested.files['App.tsx'], /\.\/my_card_2/)
assert.match(nested.files['my_card.tsx'], /\.\/index/)
assert.equal(nested.files['style.css'], 'p{color:red}\nbutton{padding:8px}')
assert.equal(Object.keys(nested.files).length, 5)
await assert.rejects(streamedProject([planHeader + '\n@@App.tsx\ncode\n@@../escape.ts\ncode']), /路径不安全/)
console.log('PASS virtual paths, import resolution, CSS merge, trailing attachments and traversal rejection')
const repairedRounds = []
const repairedPlan = await planCase(
  malformed,
  ['接龙\n填写后提交', planHeader.replace('接龙成功', '完成'), planHeader],
  repairedRounds,
)
assert.deepEqual(repairedRounds, [0, 1, 2, 3])
assert.deepEqual(repairedPlan.files, signup)
const localRounds = []
await planCase(
  planHeader
    .replace('@@check ', '  @@check：')
    .replaceAll('>', ' → ')
    .replace('|', '｜')
    .replace('填写后提交', '填写后\n提交'),
  [],
  localRounds,
)
assert.deepEqual(localRounds, [0])
const failedRounds = []
await assert.rejects(planCase(malformed, Array(20).fill('接龙\n提交'), failedRounds), /验收目标/)
assert.deepEqual(failedRounds, [0, ...cycle])
const blockedRounds = []
await assert.rejects(planCase('@@blocked', [], blockedRounds), /超出当前能力/)
assert.deepEqual(blockedRounds, [0])
console.log(
  'PASS plan normalization, bounded repair, unchanged files, protected checks and capability rejection',
)

// 不扩大联合类型，只允许唯一匹配的兄弟字段，复验实际价格与新增草案。
const quoteFiles = {
  'types.ts':
    "export type WorkType='插画'|'封面';export type Scope='网络传播'|'全渠道买断';export interface Input { workType: WorkType; license: Scope }",
  'business.ts':
    "import type {Input} from './types'\nexport function fee(input:Input){return input.workType === '全渠道买断' ? 180 : 0}",
  'App.tsx':
    "import {fee} from './business'\n" +
    `function App(){
 const [title,setTitle]=React.useState('')
 const [saved,save]=React.useState(false)
 const cost=fee({workType:'插画',license:'全渠道买断'})
 return <form onSubmit={e=>{e.preventDefault();save(true)}}>
 <label>作品名称<input name="title" required value={title} onChange={e=>setTitle(e.target.value)}/></label>
 <label>作品类型 <b aria-label="必填">*</b><select><option value="a">插画</option></select></label>
 <button>保存</button><p>插画 · 180</p>
 {saved&&<p>{title} · {cost}</p>}</form>
}`,
  'style.css': 'button{padding:8px}',
}
const quoteSmoke = ['填写:作品类型=插画>保存', '插画 · 180']
await assert.rejects(buildApp(quoteFiles), /TS2367/)
const result2367 = await buildApp(quoteFiles, quoteSmoke, true)
assert.match(result2367.correctedFiles['business.ts'], /input.license ===/)
assert.equal(result2367.completedTitle, true)
for (const other of ['; secondary: Scope', '; secondary: string; other:Scope']) {
  await assert.rejects(
    buildApp(
      {
        ...quoteFiles,
        'types.ts': quoteFiles['types.ts'].replace('license: Scope', 'license: Scope' + other),
      },
      null,
      true,
    ),
    /TS2367/,
  )
}
await assert.rejects(
  buildApp(
    {
      ...quoteFiles,
      'App.tsx': quoteFiles['App.tsx'].replace('save(true)', 'save(false)'),
      'business.ts': result2367.correctedFiles['business.ts'],
    },
    quoteSmoke,
    true,
  ),
  /操作后未出现/,
)
console.log('PASS TS2367 field ownership, ambiguous rejection, labeled select and new visible result')

// 三类独立诊断连续出现也不应耗费模型修复预算。
const bridgeQuote = {
  ...quoteFiles,
  'Bridge.ts':
    "export type ReactNode = import('react').ReactNode\nexport const React = {useState: import('react').useState}",
  'App.tsx':
    "import { React } from './Bridge'\nfunction fieldId(children:React.ReactNode){return String(children.props.id || '')}\n" +
    quoteFiles['App.tsx'],
}
const localFixes = []
const confirmed = await engineer({
  resume: { files: bridgeQuote, smoke: quoteSmoke },
  event(role, text, extra) {
    if (extra?.fixKind) localFixes.push(extra.file)
  },
  emit() {},
  signal: new AbortController().signal,
  call() {
    assert.fail('静态可判定的修复不应调用模型')
  },
})
assert.deepEqual(localFixes, ['Bridge.ts', 'business.ts', 'App.tsx'])
assert.match(confirmed.files['App.tsx'], /isValidElement/)
await assert.rejects(
  buildApp({ ...bridgeQuote, 'Bridge.ts': bridgeQuote['Bridge.ts'] + "\nimport('./business')" }, null, true),
  /禁止动态加载/,
)
console.log('PASS layered deterministic fixes without model calls and strict module isolation')

// 旧版本拒绝的长表单必须从失败源码恢复，执行全部输入后才能通过。
const longPath = Array.from({ length: 14 }, (_, i) => '填写:字段' + i + '=示例')
  .concat('保存')
  .join('>')
const longForm = files(
  'function App(){const [ok,setOk]=React.useState(false);return <form onSubmit={e=>{e.preventDefault();setOk(true)}}>{Array.from({length:14},(_,i)=><label key={i}>字段{i}<input required/></label>)}<button>保存</button>{ok&&<p>已完成</p>}</form>}',
)
let called = 0
await engineer({
  resume: {
    files: longForm,
    planRecovery: '长表单\n填写全部后保存',
    diagnostic: '规划格式无效',
    prompt: '表单',
  },
  event() {},
  emit() {},
  signal: new AbortController().signal,
  async call(messages, round, send) {
    called++
    assert.equal(round, 1)
    assert.match(JSON.parse(messages[1].content).evidence, /保存/)
    send('长表单\n填写全部后保存\n@@check ' + longPath + '|已完成')
  },
})
assert.equal(called, 1)
console.log('PASS PLAN_002 resume with 14 required inputs and submit')

// 首屏表单不需要虚构入口。保留业务校验，实际选择目标选项并提交流程。
const quotePath =
  '新建估算>选择:项目类型=编辑插画>选择:授权范围=独家授权>选择:使用媒介=线上发布>填写:预计工时=12>填写:修改轮次=2>生成报价'
const quoteResult = '报价已生成'
const directForm = files(`import './style.css'
function App(){
 const [done,save]=React.useState(false)
 return <form onSubmit={e=>{
   e.preventDefault()
   const f=new FormData(e.currentTarget)
   save(['art','exclusive','web','1','12','2'].join()===Array.from(f.values()).join())
 }}>
 <label>项目类型 <em>必填</em><select name="kind"><option value="art">编辑插画</option></select></label>
 <label>授权范围 <em>必填</em><select name="scope"><option value="other">非独家授权</option><option value="exclusive">独家授权</option></select></label>
 <label>使用媒介 <em>必填</em><select name="media"><option value="web">线上发布</option></select></label>
 <label><span>场景数量 <em>必填</em></span><input type="number" name="count" min="1" /></label>
 <label>预计工时<input name="hours" type="number" /></label>
 <label>修改轮次<input name="edits" type="number" /></label>
 <button type="submit">生成报价</button>{done&&<p>报价已生成</p>}</form>
}`)
const actualChecks = []
const accepted = await engineer({
  resume: { files: { ...directForm }, smoke: [quotePath, quoteResult], prompt: '做一个插画师报价工具' },
  event(role, text, extra) {
    if (extra?.check) actualChecks.push(extra.check)
  },
  emit() {},
  signal: new AbortController().signal,
  call() {
    assert.fail('表单已存在时应直接验收，不调用模型修改源码')
  },
})
assert.deepEqual(actualChecks, [
  [quotePath.slice(5).replace('生成报价', '填写:场景数量=1>生成报价'), quoteResult],
])
assert.equal(accepted.files['App.tsx'], directForm['App.tsx'].replace("import './style.css'", ''))
await assert.rejects(
  buildApp(accepted.files, [quotePath.replace('独家授权', '未知选项'), quoteResult, 'form-entry'], true),
  /未能操作 授权范围.*选择:授权范围/,
)
await assert.rejects(buildApp(accepted.files, [quotePath, '错误的成功提示', 'form-entry'], true), /未出现/)
const untouched = { ...accepted.files }
const notices = []
const released = await engineer({
  resume: { files: untouched, smoke: [quotePath, quoteResult], prompt: '必须提供新建估算入口' },
  event(role, text, extra) {
    if (extra?.review) notices.push(text)
  },
  emit() {},
  signal: new AbortController().signal,
  call: async () => assert.fail('入口不匹配不应修改已构建的应用'),
})
assert.equal(released.interactionPending, true)
assert.match(notices[0], /未能操作 新建估算/)
assert.ok(released.artifact.js)
assert.deepEqual(untouched, accepted.files)
assert.ok(!accepted.interactionPending)
console.log('PASS form reconciliation and missing required entry delivered with warning')
// 从首轮增量生成进入同一调度器。跨业务验证多余入口可消解、真实入口一定执行。
for (const scenario of [
  {
    prompt: '制作活动报名页，选择场次并登记人数',
    check: '进入报名页>选择:时段=下午>填写:人数=3>提交报名|报名已登记',
    source: `function App(){
      const [done,setDone]=React.useState(false)
      return <form onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget); setDone(data.get('slot')==='pm'&&data.get('size')==='3')}}>
        <label>时段<select name="slot"><option value="am">上午</option><option value="pm">下午</option></select></label>
        <label>人数<input name="size" type="number" required/></label>
        <button>提交报名</button>{done&&<strong>报名已登记</strong>}</form>
    }`,
    adjusted: true,
  },
  {
    prompt: '库存管理，打开入库表单提交入库数量',
    check: '打开入库表单>填写:入库量=4>确认入库|库存变为14件',
    source: `function App(){
      const [open,setOpen]=React.useState(false)
      const [count,setCount]=React.useState(10)
      if(!open)return <button onClick={()=>setOpen(true)}>打开入库表单</button>
      return <form onSubmit={e=>{e.preventDefault();setCount(count+Number(new FormData(e.currentTarget).get('qty')))}}><label>入库量<input name="qty" required/></label><button>确认入库</button><p>库存变为{count}件</p></form>
    }`,
    adjusted: false,
  },
]) {
  const paths = []
  const result = await engineer({
    input: requestData(scenario.prompt, null, null),
    signal: new AbortController().signal,
    emit() {},
    event(role, text, extra) {
      if (extra?.check) paths.push(extra.check)
    },
    async call(messages, round, send) {
      assert.equal(round, 0, '首轮验收应在无模型补丁的情况下通过')
      const stream = [
        '演示应用',
        scenario.prompt,
        '@@check ' + scenario.check,
        '@@App.tsx',
        scenario.source,
        '@@style.css',
        'form{display:grid}',
      ].join('\n')
      for (let offset = 0; offset < stream.length; offset += 17) send(stream.slice(offset, offset + 17))
    },
  })
  assert.ok(!result.interactionPending)
  assert.equal(result.files['App.tsx'], scenario.source)
  assert.equal(paths.length, Number(scenario.adjusted))
  if (scenario.adjusted)
    assert.deepEqual(paths[0], scenario.check.slice(scenario.check.indexOf('>') + 1).split('|'))
}
console.log('PASS first-generation event registration and inventory with real navigation')

// 重名控件禁止猜测；已有说明包含成功文案时，空操作仍不能通过验收。
await assert.rejects(
  buildApp(
    files(
      'function App(){return <form><label>组别<select><option>A</option></select></label><select aria-label="组别"><option>A</option></select><button>提交</button></form>}',
    ),
    ['选择:组别=A>提交', '已提交'],
  ),
  /未能操作 组别/,
)
await assert.rejects(
  buildApp(files('function App(){return <div><p>操作后将显示已归档</p><button>归档</button></div>}'), [
    '归档',
    '已归档',
  ]),
  /操作后未出现/,
)
console.log('PASS ambiguous fields and pre-existing help text cannot satisfy acceptance')

// 使用完整首轮响应验证豁免边界。硬失败由严格检查器和相同的沙箱验证。
for (const check of ['未定义入口|已预约', '演示|已预约', '演示']) {
  const notices = []
  const app = await engineer({
    input: requestData('创建一个预约页面', null, null),
    signal: new AbortController().signal,
    event(role, text, extra) {
      if (extra?.review) notices.push(text)
    },
    emit() {},
    async call(messages, round, send) {
      assert.equal(round, 0, '仅交互验收失败时不消费修复额度')
      send(
        [
          '预约',
          '预约成功后显示结果',
          '@@check ' + check,
          '@@App.tsx',
          'function App(){return <button>演示</button>}',
          '@@style.css',
          'button{color:red}',
        ].join('\n'),
      )
    },
  })
  assert.equal(app.interactionPending, true)
  assert.ok(app.artifact.js)
  assert.equal(notices.length, 1)
  assert.doesNotMatch(JSON.stringify(app), /可见控件|未能操作|操作后未出现/)
}
await assert.rejects(
  buildForDelivery(
    files('function App(){return <button onClick={()=>{throw Error("未能操作")}}>执行</button>}'),
    ['执行', '已完成'],
  ),
  /构建失败 · 未能操作$/,
)
await assert.rejects(
  buildForDelivery(files('function App(){return <div/>}'), ['执行', '已完成']),
  /App 未渲染|页面为空/,
)
await assert.rejects(
  buildForDelivery(files('function App(){return <div>{undeclaredSymbol}</div>}'), ['执行', '已完成']),
  /TS2304/,
)
await assert.rejects(
  buildForDelivery(files('function App(){fetch("/api");return <div>加载</div>}'), ['执行', '已完成']),
  /构建失败/,
)
console.log(
  'PASS interaction warnings never mask runtime exceptions, blank pages, type errors or safety failures',
)

// React 类型转发的处理不依赖文件名或业务，仍必须真的编译、渲染并完成交互。
const aliases =
  "export namespace React {\n  export type ReactNode = import('react').ReactNode\n  export type CSSProperties = import('react').CSSProperties\n  export type FormEvent<T = Element> = import('react').FormEvent<T>\n}"
const forwarded = {
  'App.tsx':
    "import './style.css'\nimport {Panel} from './Panel'\nimport {Label} from './Label'\nimport {Note} from './Note'\nfunction App(){return <><Label/><Panel/><Note/></>}",
  'Panel.tsx':
    "import {React} from './Bindings'\nexport function Panel(){const [done,setDone]=React.useState(false);const label:React.ReactNode=done?'已确认':'确认';const s:React.CSSProperties={padding:4};return <button style={s} onClick={()=>setDone(true)}>{label}</button>}",
  'Bindings.ts': aliases,
  'Label.tsx':
    "import type { ReactNode } from 'react'\nexport function Label(){const label:ReactNode='收件箱';return <h2>{label}</h2>}",
  'Note.tsx':
    "import type { CSSProperties } from 'react'\nexport function Note(){const css:CSSProperties={margin:1};return <p style={css}>提示</p>}",
  'style.css': 'button{color:green}',
}
const bridgeResult = await engineer({
  resume: { files: { ...forwarded }, smoke: ['确认', '已确认'] },
  event() {},
  emit() {},
  signal: new AbortController().signal,
  call() {
    assert.fail('纯类型转发不应请求模型')
  },
})
assert.equal(bridgeResult.interactionPending, undefined)
assert.match(bridgeResult.files['Bindings.ts'], /export \{ React \}/)
assert.doesNotMatch(bridgeResult.files['App.tsx'], /style\.css/)
for (const code of [
  aliases.replace("'react'", "'external'"),
  aliases.replace('ReactNode =', 'Other ='),
  aliases.replace('export namespace', 'export declare namespace'),
  aliases.replace('namespace React {', 'namespace React { export const x = 1;'),
  aliases + "\nconst dynamic=import('react')",
])
  await assert.rejects(buildApp({ ...forwarded, 'Bindings.ts': code }, null, true), /禁止动态加载/)
console.log('PASS offline React type bridges, genuine browser interaction and strict namespace boundaries')

// 失败补丁不污染下一轮输入。重复无效响应提前退出，保留原始编译错误。
const broken = {
  'App.tsx': "import {cost} from './Price'\nfunction App(){return <button>{cost}</button>}",
  'Price.ts': 'export const cost = missingValue',
  'style.css': 'button{color:green}',
}
const emptyPrice = JSON.stringify([
  { file: 'App.tsx', old: '{cost}</button>', new: '{100}</button>' },
  { file: 'Price.ts', old: broken['Price.ts'], new: '' },
])
for (const repeat of [false, true]) {
  const called = []
  const run = engineer({
    resume: { files: { ...broken } },
    signal: new AbortController().signal,
    event() {},
    emit() {},
    async call(messages, round, send) {
      called.push(round)
      const data = JSON.parse(messages[1].content)
      assert.deepEqual(data.files, broken)
      assert.match(data.diagnostic, /TS2304/)
      if (round === 2) assert.match(data.feedback, /Price.ts 修改后为空/)
      send(
        round === 1 || repeat
          ? emptyPrice
          : JSON.stringify([{ file: 'Price.ts', old: 'missingValue', new: '88' }]),
      )
    },
  })
  if (repeat) await assert.rejects(run, /TS2304.*最后补丁被拒绝.*Price.ts 修改后为空.*重复返回/)
  else assert.equal((await run).files['Price.ts'], 'export const cost = 88')
  assert.deepEqual(called, [1, 2])
}
console.log('PASS atomic patch rejection, clean retries and early termination on repeated invalid edits')

// 大工程中的小改动只应改变目标文字，无关代码包括中文和同名业务字段必须保持原样。
const portfolio = {
  header: { type: 'source', title: '作品集' },
  files: {
    'App.tsx':
      "function App(){const location='广州';const confirm=()=>location;const data={parent:'设计',prompt:'请输入'};return <main><h1>Lin Studio</h1><p role=\"alert\">{data.parent} {data.prompt} {confirm()} https://example.org</p></main>}",
    'style.css': 'main{color:green}/*' + '中文'.repeat(8000) + '*/',
  },
}
for (const [selection, expected] of [
  ['选区 1,1,200,30 / 390×844 HEADER>H1:1', true],
  ['选区 1,1,200,30 / 390×844 HEADER:1', false],
]) {
  const input = requestData('1. 改个水果的名字', portfolio, selection)
  const payload = JSON.parse(input[1].content)
  if (expected) {
    assert.equal(payload.rename, 'Lin Studio')
    assert.ok(input[1].content.length < 500)
  } else assert.equal(payload.localized, true)
  const result = await engineer({
    input,
    base: portfolio,
    event() {},
    emit() {},
    signal: new AbortController().signal,
    async call(m, round, send) {
      assert.equal(round, 0)
      send(
        JSON.stringify(
          expected ? { text: '芒果 Studio' } : [{ file: 'App.tsx', old: 'Lin Studio', new: '芒果 Studio' }],
        ),
      )
    },
  })
  assert.deepEqual(result.files, {
    ...portfolio.files,
    'App.tsx': portfolio.files['App.tsx'].replace('Lin Studio', '芒果 Studio'),
  })
}
for (const snippet of [
  'window.fetch("/api")',
  'alert("x")',
  'window.location.href="https://example.org"',
  'window.open("x")',
])
  await assert.rejects(
    buildApp(files('function App(){' + snippet + ';return <p>OK</p>}')),
    /App.tsx:1:\d+ · 沙箱不支持浏览器接口/,
  )
console.log('PASS local label edit, large-project patch, business identifiers and browser-only checks')

// 多通道交互用翻页器做回归，避免将流程写成某一款应用的专用规则。
const deckSource = `function App(){
  const [n,set]=React.useState(1)
  React.useEffect(()=>{
    const key=(e:KeyboardEvent)=>{if(e.key==='ArrowRight')set(v=>v+1)}
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[])
  return <main><p>方向键或滑动切换</p><section data-interactive style={{touchAction:'none',height:180}}>第{n}页</section><button onClick={()=>set(1)}>重置</button></main>
}`
const addGesture = {
  file: 'App.tsx',
  old: '<section data-interactive',
  new: '<section onPointerUp={()=>set(v=>v+1)} data-interactive',
}
async function reviewDeck(patch) {
  const calls = []
  const response = [
    '画册',
    '左右滑动或方向键翻页',
    '@@check 按:向右>滑动:向左|区域变化',
    '@@App.tsx',
    deckSource,
    '@@style.css',
    'section{padding:8px}',
  ].join('\n')
  const result = await engineer({
    input: requestData('做一个能左右滑动的相册，支持方向键', null, null),
    signal: new AbortController().signal,
    event() {},
    emit() {},
    async call(messages, round, send) {
      calls.push(round)
      if (!round) return send(response)
      const report = JSON.parse(messages[1].content)
      assert.deepEqual(report.requiredInputs, ['按键', '滑动'])
      assert.match(report.diagnostic, /滑动无响应/)
      send(JSON.stringify([patch]))
    },
  })
  assert.deepEqual(calls, [0, 1])
  return result
}
const fixedDeck = await reviewDeck(addGesture)
assert.equal(fixedDeck.interactionPending, undefined)
assert.match(fixedDeck.files['App.tsx'], /onPointerUp/)
assert.equal(fixedDeck.artifact.inputResults, undefined)
const brokenDeck = await reviewDeck({
  ...addGesture,
  new: '<section onPointerUp={()=>unknownVariable()} data-interactive',
})
assert.equal(brokenDeck.interactionPending, true)
assert.equal(brokenDeck.files['App.tsx'], deckSource)
assert.ok(brokenDeck.artifact.js)
const clickFailure = await buildForDelivery(
  files('function App(){return <section data-interactive><button>下一页</button></section>}'),
  ['下一页', '区域变化'],
)
assert.match(clickFailure.interactionWarning, /点击后交互区域未变化/)
console.log('PASS keyboard and touch contracts, click state, isolated repair and rollback')

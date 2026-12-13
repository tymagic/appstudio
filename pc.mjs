// 桌面模板包含独立源码和可编辑提示词，模板标识用于关联既有项目。
const base = `
body{margin:0;font:15px/1.5 system-ui,"Microsoft YaHei",sans-serif;color:var(--fg);background:var(--bg)}
main{max-width:1500px;margin:auto;padding:3vw 4vw}
header,nav,footer,.row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
nav{justify-content:flex-start;gap:6px}
header{margin-bottom:32px}
header strong{font-size:22px;letter-spacing:-.6px}
h1,h2,h3,p{margin:0}h1{font-size:clamp(28px,3.6vw,56px);line-height:1.2;letter-spacing:-1px}
h2{font-size:22px}h3{font-size:16px}
small{display:block;opacity:.75;font-size:13px}
button,input,select{font:inherit;color:inherit;border:1px solid #9994;border-radius:10px;padding:9px 15px;background:transparent;max-width:100%;min-width:0}
button,select{cursor:pointer}button:hover{border-color:var(--accent)}
button[aria-pressed=true],.cta{background:var(--accent);color:white;border-color:transparent}
button:disabled{opacity:.4;cursor:default}
.grid{display:grid;gap:18px;grid-template-columns:repeat(3,minmax(0,1fr));margin-top:24px}
article{min-width:0;border-radius:18px;padding:22px;background:white}
svg{display:block;width:100%}
footer{margin-top:26px;padding-top:18px;border-top:1px solid #9995}
@media(max-width:680px){.grid{grid-template-columns:1fr}main{padding:18px 14px}header{margin-bottom:18px}article{padding:16px}button{padding:8px 10px}}
`
export const desktop = [
  [
    'pulse',
    '零售运营仪表盘',
    '制作电脑端零售分析后台，左侧门店导航，可按门店、近七天或十四天筛选演示数据，收入、订单、客单价、柱图与每日明细同步，支持切换图表指标。',
    '#484ad4',
    '#f1f4fa',
    '#1a2143',
    `const shops=['滨江店','花园店','大学城店']
const records=Array.from({length:14},(_,i)=>shops.map((n,j)=>{const orders=38+(i*17+j*29)%62;return {orders,revenue:orders*(53+(i*7+j*11)%32)}}))
function App(){
 const [shop,choose]=React.useState(-1),[days,range]=React.useState(7),[metric,pick]=React.useState('revenue')
 const rows=records.slice(-days).map(day=>day.filter((_,j)=>shop===-1||j===shop).reduce((s,x)=>({orders:s.orders+x.orders,revenue:s.revenue+x.revenue}),{orders:0,revenue:0}))
 const orders=rows.reduce((s,r)=>s+r.orders,0),money=rows.reduce((s,r)=>s+r.revenue,0)
 const values=rows.map(r=>metric==='orders'?r.orders:r.revenue)
 return <main><aside><strong>◈　Pulse</strong><small>门店筛选</small>{['全部门店',...shops].map((v,i)=><button key={i} aria-pressed={shop===i-1} onClick={()=>choose(i-1)}>{v}</button>)}</aside>
 <section><header><div><small>运营中心 / 演示报表</small><h1>{shops[shop]||'经营概览'}</h1></div><nav>{[7,14].map(d=><button key={d} aria-pressed={days===d} onClick={()=>range(d)}>近 {d} 天</button>)}</nav></header>
 <div className="grid">{['总收入','订单数','客单价'].map((v,i)=><article key={v}><small>{v}</small><b>{['¥'+money.toLocaleString(),orders,'¥'+(money/orders).toFixed(2)][i]}</b></article>)}</div>
 <article><div className="row"><h2>{metric==='orders'?'订单趋势':'收入趋势'}</h2><nav><button aria-pressed={metric==='revenue'} onClick={()=>pick('revenue')}>收入</button><button aria-pressed={metric==='orders'} onClick={()=>pick('orders')}>订单</button></nav></div>
 <div className="bars">{values.map((v,i)=><div key={i} title={String(v)}><i style={{height:(v/Math.max(...values)*85)+'%'}}/><small>{15-days+i}</small></div>)}</div></article>
 <article><h3>五月每日明细</h3>{rows.map((v,i)=><footer key={i}><span>5 月 {15-days+i} 日</span><b>{v.orders} 单</b><span>¥{v.revenue}</span></footer>)}</article></section></main>
}`,
    `main{display:grid;grid-template-columns:200px 1fr;padding:0}aside{background:#151d3b;color:white;padding:36px 21px}aside strong{font-size:25px}aside small{margin:50px 12px 12px}aside button{display:block;border:none;width:100%;text-align:left;margin-bottom:8px}section{padding:34px;min-width:0}h1{font-size:32px}.grid{margin-bottom:20px}.grid article:first-child{background:#4c4ed7;color:white}article b{font-size:clamp(21px,2.7vw,40px)}section>article{margin-bottom:20px}.bars{height:240px;display:flex;gap:2%;align-items:end;margin-top:14px}.bars div{flex:1;text-align:center;height:100%;display:flex;flex-direction:column;justify-content:end;gap:6px}.bars i{background:linear-gradient(#777cfc,#cacfff);border-radius:6px 6px 0 0}.bars div:hover i{background:#4549ce}footer{margin:10px 0;padding-top:10px}footer b{font-size:15px}@media(max-width:800px){main{display:block}aside{padding:14px}aside strong{display:block}aside small{display:none}aside button{display:inline-block;width:auto;padding:5px;font-size:13px;margin:0}section{padding:14px}.bars small{font-size:10px}}`,
    [
      ['click', '花园店'],
      ['click', '近 14 天'],
      ['click', '订单'],
      ['see', '订单趋势'],
    ],
  ],
  [
    'flow',
    '产品研发看板',
    '制作桌面端产品迭代看板，三栏展示待办、进行中、已完成，支持新增、搜索、拖放、按钮移动、删除和本地持久化。',
    '#17684b',
    '#eff4ee',
    '#17382b',
    `const stages=['待处理','进行中','已完成']
const initial=['设计新版定价页','整理访谈纪要','完善空状态插画','搭建搜索交互','移动端适配','梳理核心用户路径','确定品牌色板'].map((text,id)=>({id,text,step:id%3}))
function App(){
 const [tasks,save]=useSaved('board',initial)
 const [filter,find]=React.useState(''),[draft,write]=React.useState('')
 const move=(id:number,step:number)=>save(tasks.map(t=>t.id===id?{...t,step}:t))
 return <main><header><strong>◩　Loom / 设计组</strong><input placeholder="搜索任务" value={filter} onChange={e=>find(e.target.value)}/></header>
 <div className="row"><div><small>PROJECT 04　/　SPRINT 02</small><h1>产品迭代</h1></div>
 <form onSubmit={e=>{e.preventDefault();if(!draft.trim())return;save([{id:Date.now(),text:draft.trim(),step:0},...tasks]);write('');find('')}}><input maxLength={80} placeholder="任务名称" value={draft} onChange={e=>write(e.target.value)}/><button className="cta">＋ 新增</button></form></div>
 <div className="grid">{stages.map((s,i)=>{const list=tasks.filter(t=>t.step===i&&t.text.includes(filter));return <section key={s} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const k=e.dataTransfer.getData('text/plain');if(k)move(Number(k),i)}}><div className="row"><h3>●　{s}</h3><b>{list.length}</b></div>
 {list.map(t=><article draggable onDragStart={e=>e.dataTransfer.setData('text/plain',String(t.id))} key={t.id}><small>#{String(t.id).slice(-4)}　{['体验','研发','设计'][t.id%3]}</small><h2>{t.text}</h2><footer><nav>{i>0&&<button onClick={()=>move(t.id,i-1)}>上一步</button>}{i<2&&<button onClick={()=>move(t.id,i+1)}>{i?'完成':'开始'}</button>}</nav><button onClick={()=>save(tasks.filter(x=>x.id!==t.id))}>删除</button></footer></article>)}
 {!list.length&&<p>暂无任务</p>}</section>})}</div></main>
}`,
    `header{padding-bottom:22px;border-bottom:1px solid #becfc7}h1{margin-top:6px}form{display:flex;gap:6px;max-width:100%}input{background:white}form input{flex:1}section{background:#e1e9e2;border-radius:19px;padding:16px;min-height:200px}section:nth-child(2){background:#eee7d4}section:nth-child(3){background:#d5e9df}article{padding:18px;margin-top:14px;cursor:grab;box-shadow:0 3px 8px #14343308}article small{display:inline-block;background:#edf2e6;padding:4px 8px;border-radius:8px;font-weight:650}h2{font-size:18px;margin-top:13px;overflow-wrap:anywhere}footer button{padding:5px 9px;font-size:13px;background:#f5f7f5;border:0}footer{margin-top:18px;padding-top:12px}.row>b{background:#ffffffad;padding:2px 9px;border-radius:20px}`,
    [
      ['click', '开始'],
      ['see', '上一步'],
    ],
  ],
  [
    'form',
    '构间建筑事务所',
    '设计 PC 端建筑事务所官网，米白纸张色、衬线标题与原创几何建筑插画，可筛选住宅与公共项目，切换作品和展开项目说明。',
    '#8b4b35',
    '#f7f4ec',
    '#252620',
    `const works=[['山间庭院','住宅','杭州','2025','两座错落的庭院通过半室外连廊相接，山风穿堂而过。'],['白石图书馆','公共','苏州','2024','锯齿天窗引入北向柔光，开放书架围合安静的阅读场。'],['临海居所','住宅','泉州','2023','长廊与台阶沿地势展开，将海平线引入每一间起居室。']]
function App(){
 const [cat,set]=React.useState('全部'),[idx,pick]=React.useState(0),[open,toggle]=React.useState(false)
 const list=works.filter(w=>cat==='全部'||w[1]===cat)
 const w=list[idx],n=works.indexOf(w)
 return <main><header><strong>构间　/　FORM</strong><nav>{['全部','住宅','公共'].map(c=><button key={c} aria-pressed={cat===c} onClick={()=>{set(c);pick(0);toggle(false)}}>{c}</button>)}</nav></header>
 <article><div><small>SELECTED WORK　0{n+1}</small><h1>{w[0]}</h1><p>{w[2]}　·　{w[1]}　/　{w[3]}</p>
 <button onClick={()=>toggle(!open)}>{open?'收起说明 −':'项目说明 ＋'}</button>{open&&<p>{w[4]}</p>}</div>
 <svg viewBox="0 0 620 520" aria-label="建筑概念插画">
 <rect width="620" height="520" fill={['#d1d5c6','#b6c7cc','#e7bea3'][n]}/><circle cx={460-n*115} cy="105" r="64" fill="#fff4ce"/><path d="M0 250L80 157 214 261 348 134 520 255 620 188V520H0" fill="#818e79"/><path d="M0 355L620 280V520H0" fill="#bda98d"/>
 <path d="M30 404L343 302 610 391 321 496Z" fill="#776858"/>
 <g transform={'translate(0 '+n*18+')'}><path d="M64 244L348 153V356L64 438Z" fill="#f9f1db"/><path d="M348 153L560 232V412L348 356Z" fill="#8f735d"/>
 {Array.from({length:7+n},(_,i)=><path key={i} d="M0 0L20 -6V114L0 120Z" transform={'translate('+(87+i*(33-n*3))+' '+(275-i*9)+')'} fill="#36403a"/>)}
 <path d="M57 246L345 146 565 226V250L345 174 57 272Z" fill="#e2c299"/><path d="M393 255L520 295V389L393 354Z" fill="#443e36"/></g>
 <path d="M0 500L185 455 316 520H0" fill="#ede1c7"/></svg></article>
 <footer><small>构间建筑事务所　© 2026</small><nav><span>{idx+1} / {list.length}</span><button disabled={list.length===1} onClick={()=>{pick((idx+1)%list.length);toggle(false)}}>下一项目 →</button></nav></footer></main>
}`,
    `header{border-bottom:1px solid;padding-bottom:20px}article{display:grid;grid-template-columns:40% 60%;align-items:center;padding:0;background:none;border-radius:0}article div{padding:12px 24px 12px 0}h1{font-family:Georgia,serif;font-weight:400;font-size:clamp(36px,5.8vw,84px);margin:26px 0 16px}article small{letter-spacing:3px}p{margin:18px 0 35px;line-height:1.9}button{border:0;border-radius:0}article button,footer button{border-bottom:1px solid;padding:10px 0}button:hover{opacity:.72}footer{border-top:1px solid}@media(max-width:680px){article{display:flex;flex-direction:column-reverse;align-items:stretch}header{gap:18px}h1{margin:12px 0}p{margin:10px 0}}`,
    [
      ['click', '公共'],
      ['see', '白石图书馆'],
      ['click', '项目说明 ＋'],
      ['see', '收起说明 −'],
    ],
  ],
  [
    'keys',
    '机械键盘定制店',
    '制作 PC 机械键盘产品定制页。左侧为随配色实时变化的键盘插图，右侧可选配色和轴体、调整数量和总价、保存配置，模拟提交订单。',
    '#252423',
    '#fcfbf9',
    '#262524',
    `const colors=['雾白','青苔','暮紫'],switches=['静音红轴','段落茶轴']
function App(){
 const [config,set]=useSaved('keys',{tone:0,axis:0,num:1})
 const [order,save]=useSaved('order','')
 const {tone,axis,num}=config
 const price=(499+tone*30+axis*50)*num
 const hues=['#ecdfcb','#90ae93','#bca9ed']
 return <main><header><strong>Type / Lab</strong><small>定制系列　·　01</small></header>
 <article><section style={{background:['#e5e3dd','#dce5d6','#e9e1f2'][tone]}}><small>TL　/　WIRELESS</small>
 <svg viewBox="0 0 640 420"><g transform="rotate(-10 320 210)"><rect x="33" y="118" width="574" height="228" rx="22" fill="#10101940"/><rect x="33" y="101" width="574" height="228" rx="22" fill="#353336"/>
 {Array.from({length:65},(_,i)=>{const x=i%13,y=Math.floor(i/13);return <g key={i} transform={'translate('+(49+x*42)+' '+(115+y*41)+')'}><rect width="38" height="38" rx="6" fill={i===0||i===38?'#ff693d':x===0||x===12?'#808081':hues[tone]}/><path d="M4 33h30" stroke="#0002" strokeWidth="4"/><text x="16" y="20" fontSize="10">{String.fromCharCode(65+i%26)}</text></g>})}</g></svg>
 <b>{colors[tone]}　/　{switches[axis]}</b></section>
 <div><small>无线机械键盘</small><h1>Type 65</h1><h2>¥{price}</h2>
 <h3>01　配色</h3><nav>{colors.map((c,i)=><button key={c} aria-pressed={i===tone} onClick={()=>set({...config,tone:i})}>{c}</button>)}</nav>
 <h3>02　轴体</h3><nav>{switches.map((c,i)=><button key={c} aria-pressed={i===axis} onClick={()=>set({...config,axis:i})}>{c}</button>)}</nav>
 <footer><nav><button disabled={num<=1} onClick={()=>set({...config,num:num-1})}>−</button>{num}<button disabled={num>=9} onClick={()=>set({...config,num:num+1})}>＋</button></nav>
 <button className="cta" onClick={()=>save(colors[tone]+' / '+switches[axis]+' × '+num+' · ¥'+price)}>模拟下单</button></footer>{order&&<p>最近订单　{order}</p>}</div></article></main>
}`,
    `article{display:grid;grid-template-columns:56% 1fr;gap:4vw;background:none;padding:0}section{display:flex;flex-direction:column;justify-content:space-between;border-radius:20px;padding:28px}section small{letter-spacing:3px}article>div{padding:26px 0}h1{font-size:clamp(44px,6vw,90px);letter-spacing:-3px}h2{font-weight:450;font-size:30px}h3{margin:25px 0 10px}p{margin-top:18px}button{border-radius:30px}footer .cta{background:#ec5529}header{padding-bottom:16px;border-bottom:1px solid #ddd}@media(max-width:740px){article{display:block}section{padding:18px}}`,
    [
      ['click', '青苔'],
      ['see', '¥529'],
      ['click', '＋'],
      ['see', '¥1058'],
      ['click', '模拟下单'],
      ['prefix', '最近订单'],
    ],
  ],
]
export function pcTemplate([id, title, prompt, color, bg, fg, tsx, style, steps], persist) {
  return {
    id: 'preset-' + id,
    title,
    prompt,
    header: { type: 'source', title, color },
    files: {
      'App.tsx': persist + tsx,
      'style.css': ':root{--bg:' + bg + ';--fg:' + fg + ';--accent:' + color + '}' + base + style,
    },
    steps,
  }
}

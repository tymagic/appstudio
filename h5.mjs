// 移动端模板的源码字符串会写入工程，修改后需重新构建模板并验证交互。
// Source templates. Run node build-h5.mjs to verify and package.
const core = `
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,"Microsoft YaHei",sans-serif}
main{max-width:560px;margin:auto;padding:20px 16px 40px}
header,section,nav,footer{display:flex;align-items:center;justify-content:space-between;gap:8px}
header{font-size:12px;letter-spacing:1px;font-weight:750;margin-bottom:18px}
article{position:relative;isolation:isolate;overflow:hidden;border-radius:22px;padding:24px 18px;margin-bottom:22px;background:var(--hero);color:var(--light)}
article svg{position:absolute;right:-8px;bottom:0;width:44%;height:100%;z-index:-1}
h1{font-size:clamp(26px,7vw,36px);line-height:1.15;letter-spacing:-1px;margin:14px 0 9px}
h2{font-size:18px;margin:22px 0 12px}
small{display:block;opacity:.74;font-size:12px}b{font-weight:700}
section{padding:15px 12px;margin:9px 0;border-radius:16px;background:var(--paper)}
section div{flex:1;min-width:0;overflow-wrap:anywhere}
button,input{font:inherit;border:0;padding:10px 13px;border-radius:12px;color:inherit;background:var(--paper);max-width:100%}
button{cursor:pointer;font-weight:600;transition:transform .16s;font-size:14px}
button:active{transform:scale(.96)}
button:disabled{opacity:.55;cursor:default}
.primary,button[aria-pressed=true]{background:var(--ink);color:var(--bg)}
nav{justify-content:flex-start;flex-wrap:wrap}
footer{margin-top:20px;padding:12px;background:var(--paper);border-radius:16px}
input{width:100%;background:var(--bg);border:1px solid #8884;min-width:0}
p{margin:10px 0}em{font-style:normal;color:var(--accent);font-weight:750}
@media(max-width:360px){main{padding:14px 10px}button{padding:9px}article{padding:20px 12px}}
`
export const persist = `function useSaved<T>(key:string,initial:T){
 const [v,set]=React.useState<T>(()=>JSON.parse(localStorage.getItem(key)||'null')??initial)
 React.useEffect(()=>{localStorage.setItem(key,JSON.stringify(v))},[v,key])
 return [v,set] as const
}
`
export const cases = [
  [
    'brew',
    '山野咖啡点单',
    '制作移动咖啡自取网页，支持冷热规格、加减购物车、模拟下单、保存取餐号，使用奶油色和松绿插画。',
    '#145547',
    `const menu=['桂花燕麦拿铁','山茶美式','黑糖厚乳','云朵抹茶']
const prices=[26,18,24,28]
function App(){
 const [ice,setIce]=React.useState(false)
 const [cart,setCart]=useSaved<number[]>('cart',Array(8).fill(0))
 const [ticket,setTicket]=useSaved('ticket','')
 const change=(k:number,n:number)=>setCart(cart.map((v,i)=>i===k?Math.max(0,v+n):v))
 const total=cart.reduce((s,v,i)=>s+v*prices[i%4],0)
 return <main><header>山野 COFFEE <span>湖畔店 · 自取</span></header>
 <article><small>SEASONAL BLEND</small><h1>桂花入秋</h1>燕麦拿铁 · ¥26
 <svg viewBox="0 0 160 160"><circle cx="93" cy="83" r="64" fill="#f3be61"/><g transform="rotate(12 80 80)"><path d="M44 43h79l-10 100H55z" fill="#fff4da"/><path d="M40 38h87v12H40z" fill="#392a22"/><path d="M46 74h73l-3 41H51z" fill="#97502f"/><path d="M66 98q13-28 32-11-9 24-32 11" fill="#ffca70"/></g></svg></article>
 <nav>{['热饮','冰饮'].map((v,i)=><button key={v} aria-pressed={ice===!!i} onClick={()=>setIce(!!i)}>{v}</button>)}</nav>
 {menu.map((name,i)=>{const k=i+(ice?4:0);return <section key={i}><div><b>{name}</b><small>{ice?'冰':'热'} · ¥{prices[i]}</small></div>{cart[k]>0&&<><button onClick={()=>change(k,-1)}>−</button>{cart[k]}</>}<button aria-label={'添加'+name} className="primary" onClick={()=>change(k,1)}>＋</button></section>})}
 <footer><div><b>合计 ¥{total}</b><small>热 {cart.slice(0,4).reduce((a,b)=>a+b,0)} 杯 · 冰 {cart.slice(4).reduce((a,b)=>a+b,0)} 杯</small></div><button disabled={!total} className="primary" onClick={()=>{setTicket('取餐号 A'+String(Date.now()).slice(-3)+' · ¥'+total);setCart(Array(8).fill(0))}}>模拟下单</button></footer>
 {ticket&&<p>最近订单 · {ticket}</p>}</main>
}`,
    '#f6f2e8',
    '#154f40',
    '#fff8e8',
    '#fff',
    '#985724',
    [
      ['click', '＋'],
      ['see', '合计 ¥26'],
      ['click', '模拟下单'],
      ['prefix', '最近订单'],
    ],
  ],
  [
    'sound',
    '回声音乐节',
    '制作双日音乐节 H5，按日期查看演出时间和舞台，支持收藏演出、筛选我的日程和本地保存。使用暗紫和荧光黄。',
    '#5845b8',
    `const bands=['橙色卫星','远海电台','玻璃星球','微光合唱团','南方航线','山谷声场']
function App(){
 const [day,set]=React.useState(0)
 const [saved,save]=useSaved<number[]>('lineup',[])
 return <main><header>ECHO / FEST <span>滨江公园 · 2 DAYS</span></header>
 <article><small>OPEN AIR　/　LIVE</small><h1>回声音乐节</h1>06.12 — 06.13
 <svg viewBox="0 0 160 160"><g transform="translate(92 79)" fill="#eaff64">{Array.from({length:14},(_,i)=><ellipse key={i} rx="10" ry="76" transform={'rotate('+i*13+')'}/>)}</g><circle cx="92" cy="79" r="26" fill="#191722"/><circle cx="92" cy="79" r="7" fill="#eaff64"/></svg></article>
 <nav>{['6 月 12 日','6 月 13 日','我的日程'].map((v,i)=><button aria-pressed={i===day} key={i} onClick={()=>set(i)}>{v}</button>)}</nav>
 <h2>{day===2?'收藏 '+saved.length+' 场':'演出时间表'}</h2>
 {day===2&&!saved.length&&<p>在时间表点收藏，安排你的音乐之旅。</p>}
 {bands.map((name,i)=>{const liked=saved.includes(i);return (day===2?liked:Math.floor(i/3)===day)&&<section key={name}><em>{16+i%3*2}:00</em><div><b>{name}</b><small>6.{12+Math.floor(i/3)} · {i%2?'草坪':'主'}舞台</small></div><button aria-pressed={liked} onClick={()=>save(liked?saved.filter(n=>n!==i):[...saved,i])}>{liked?'已收藏':'收藏'}</button></section>})}
 </main>
}`,
    '#171621',
    '#7854ec',
    '#fff',
    '#282637',
    '#eaff64',
    [
      ['click', '收藏'],
      ['click', '我的日程'],
      ['see', '收藏 1 场'],
    ],
  ],
  [
    'walk',
    '海岸漫步打卡',
    '创建海边城市步行路线 H5，展示四个站点、距离和游览提示，可查看站点详情、打卡、撤销，自动保存路线进度。',
    '#1562bc',
    `const spots=[['白塔灯台','迎着海风，从灯塔下的蓝色步道出发。','起点'],['蓝湾栈道','靠右沿木栈道前行，转角处可望见白帆。','0.9 km'],['风铃书屋','在二楼窗边找一本旅行小志。','1.8 km'],['日落码头','从西侧石阶登上观景台，等待日落。','3.2 km']]
function App(){
 const [done,set]=useSaved<number[]>('checkins',[])
 const [open,focus]=React.useState(0)
 return <main><header>COAST WALK <span>徒步 · 约 70 分钟</span></header>
 <article><small>沿海路线　01</small><h1>去海边走走</h1>3.2 km · 已打卡 {done.length}/4
 <svg viewBox="0 0 160 160"><circle cx="95" cy="54" r="34" fill="#ffe186"/><path d="M0 130L60 90 88 117 160 56V160H0" fill="#177a70"/><path d="M0 148Q60 110 160 124V160H0" fill="#85d8e5"/><path d="M66 113l5-63h16l5 63" fill="white"/><path d="M64 51l15-18 14 18M69 74h20v10H69" fill="#ff6854"/></svg></article>
 {done.length===4&&<h2>全程完成，恭喜抵达！</h2>}
 {spots.map(([title,tip,km],i)=><div className="stop" key={i}><section><em>0{i+1}</em><div><button aria-expanded={open===i} onClick={()=>focus(open===i?-1:i)}>{title}</button><small>{km}</small></div><button className="primary" onClick={()=>set(done.includes(i)?done.filter(v=>v!==i):[...done,i])}>{done.includes(i)?'撤销':'打卡'}</button></section>{open===i&&<p>{tip}</p>}</div>)}</main>
}`,
    '#edf6fd',
    '#2671cd',
    '#fff',
    '#fff',
    '#18766d',
    [
      ['click', '打卡'],
      ['see', '撤销'],
      ['click', '蓝湾栈道'],
      ['see', '靠右沿木栈道前行，转角处可望见白帆。'],
    ],
  ],
  [
    'split',
    '旅行分账本',
    '做一个三人旅行 AA 账本网页，输入事项、金额并指定付款人，支持删除，按分精确平摊，自动计算谁转给谁，刷新保留账单。',
    '#a23923',
    `const people=['小雨','阿森','乐乐']
function App(){
 const [rows,save]=useSaved('bills',[{name:'海边午餐',sum:18600,who:0},{name:'车费',sum:6600,who:1}])
 const [who,pick]=React.useState(0)
 const [item,title]=React.useState(''),[amount,price]=React.useState('')
 const total=rows.reduce((a,r)=>a+r.sum,0)
 const money=(n:number)=>'¥'+(n/100).toFixed(2)
 const balance=people.map((_,i)=>rows.filter(r=>r.who===i).reduce((s,r)=>s+r.sum,0)-Math.floor(total/3)-Number(i<total%3))
 const pay:string[]=[]
 for(let i=0;i<3;i++)for(let j=0;j<3;j++)if(balance[i]<0&&balance[j]>0){
 const n=Math.min(-balance[i],balance[j]);balance[i]+=n;balance[j]-=n
 pay.push(people[i]+' → '+people[j]+'　'+money(n))
 }
 const cents=Math.round(Number(amount)*100)
 return <main><header>TRIP / AA <span>周末旅行 · 3 人</span></header>
 <article><small>旅行总支出</small><h1>{money(total)}</h1>人均约 {money(Math.round(total/3))}
 <svg viewBox="0 0 160 160"><g transform="rotate(-18 90 80)"><rect x="45" y="27" width="97" height="112" rx="9" fill="#fff4ce"/><path stroke="#f5935e" strokeWidth="6" d="M60 53h60M60 68h42M60 84h60"/><circle cx="110" cy="113" r="30" fill="#882e24"/><text x="110" y="122" fill="white" textAnchor="middle" fontSize="26">¥</text></g></svg></article>
 <h2>结算建议</h2>{pay.length?pay.map(t=><section key={t}><b>{t}</b></section>):'已结清'}
 <h2>记一笔</h2><nav>{people.map((v,i)=><button key={i} aria-pressed={who===i} onClick={()=>pick(i)}>{v}付款</button>)}</nav>
 <section><input maxLength={20} placeholder="事项" value={item} onChange={e=>title(e.target.value)}/><input placeholder="金额" inputMode="decimal" value={amount} onChange={e=>price(e.target.value)}/><button className="primary" disabled={!item.trim()||!/^\\d{1,6}(\\.\\d{1,2})?$/.test(amount)||!cents} onClick={()=>{save([...rows,{name:item.trim(),sum:cents,who}]);title('');price('')}}>添加</button></section>
 <h2>明细</h2>{rows.map((r,i)=><section key={i}><div>{r.name}<small>{people[r.who]}付款</small></div><b>{money(r.sum)}</b><button onClick={()=>save(rows.filter((_,j)=>i!==j))}>删除</button></section>)}
 </main>
}`,
    '#fff4e7',
    '#fa7845',
    '#351b20',
    '#fff',
    '#922b1e',
    [
      ['click', '删除'],
      ['see', '¥66.00'],
    ],
  ],
]
export function template([id, title, prompt, color, code, bg, hero, light, paper, accent, steps]) {
  const ink = id === 'sound' ? '#f8f7ff' : color
  const css =
    ':root{--bg:' +
    bg +
    ';--ink:' +
    ink +
    ';--hero:' +
    hero +
    ';--light:' +
    light +
    ';--paper:' +
    paper +
    ';--accent:' +
    accent +
    '}' +
    core +
    (id === 'walk' ? '.stop button:first-child{padding:0}.stop p{margin:-6px 0 12px;padding:10px 16px}' : '')
  return {
    id: 'preset-' + id,
    title,
    prompt,
    header: { type: 'source', title, color },
    files: { 'App.tsx': persist + code, 'style.css': css },
    steps,
  }
}

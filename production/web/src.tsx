import {useState,useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import CodeMirror from '@uiw/react-codemirror'
import {javascript} from '@codemirror/lang-javascript'
import './style.css'

type Job = {phase:string,html?:string,files?:Record<string,string>}
type Version = {id:string,title:string}

async function post<T>(route:string, data:object={}):Promise<T>{
  const res=await fetch('/api/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  if(!res.ok)throw Error(res.status===429?'今日生成额度已用完':'请求失败 · '+res.status)
  return res.json()
}
function App(){
  const [history,setHistory]=useState<Version[]>(()=>JSON.parse(localStorage.getItem('versions')||'[]'))
  const [id,setId]=useState(history[0]?.id||'')
  const [text,setText]=useState('')
  const [job,setJob]=useState<Job>()
  const [file,setFile]=useState('')
  const [link,setLink]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [ready,setReady]=useState(false)
  useEffect(()=>{post('session').then(()=>setReady(true)).catch(e=>setError(e.message))},[])
  useEffect(()=>{
    setJob(undefined);setFile('');setLink('');setError('')
    if(!id||!ready)return
    let stale=false,timer:number
    async function read(){
      try{
        const next=await post<Job>('get',{id})
        if(stale)return
        setJob(next)
        if(['queued','running'].includes(next.phase))timer=window.setTimeout(read,2500)
      }catch(e){if(!stale)setError(String(e))}
    }
    read()
    return ()=>{stale=true;clearTimeout(timer)}
  },[id,ready])
  async function run(publish=false){
    setBusy(true);setError('')
    try{
      if(publish){
        setLink((await post<{url:string}>('publish',{id})).url)
      }else{
        const key=Array.from(crypto.getRandomValues(new Uint8Array(24)),v=>v.toString(16).padStart(2,'0')).join('')
        const {id:created}=await post<{id:string}>('create',{key,prompt:text,parent:job?.phase==='ready'?id:''})
        const versions=[{id:created,title:text.trim().slice(0,22)},...history]
        localStorage.setItem('versions',JSON.stringify(versions))
        setHistory(versions);setId(created);setText('')
      }
    }catch(e){setError(String(e))}finally{setBusy(false)}
  }
  const pending=job?.phase==='queued'||job?.phase==='running'
  return <main><aside><h2>App Studio</h2>
    <select aria-label="项目版本" disabled={busy} onChange={e=>setId(e.target.value)} value={id}>
      <option value="">新项目</option>{history.map(v=><option key={v.id} value={v.id}>{v.title}</option>)}
    </select>
    <textarea aria-label="需求" placeholder="描述你的网页应用…" value={text} maxLength={1200} onChange={e=>setText(e.target.value)}/>
    <button disabled={!ready||pending||busy||!text.trim()||!!id&&!job} onClick={()=>run()}>{job?.phase==='ready'?'生成新版本':'开始创建'}</button>
    <p role="status">{error||({queued:'等待生成',running:'生成与验证中',ready:'验证通过',failed:'未通过验证',expired:'任务已超时'}[job?.phase||''])}</p>
    {job?.phase==='ready'&&<button disabled={busy} onClick={()=>confirm('公开此版本？')&&run(true)}>发布至 EdgeOne</button>}
    {link&&<a target="_blank" rel="noreferrer" href={link}>打开网站 ↗</a>}
  </aside><section><nav><button onClick={()=>setFile('')}>预览</button>
    {Object.keys(job?.files||{}).map(k=><button key={k} onClick={()=>setFile(k)}>{k}</button>)}</nav>
    {file?<CodeMirror value={job?.files?.[file]} readOnly extensions={[javascript({jsx:true,typescript:true})]}/>:job?.html?<iframe title="应用预览" sandbox="allow-scripts" srcDoc={job.html}/>:<p>完成验证后在此预览应用。</p>}
  </section></main>
}
createRoot(document.getElementById('root')!).render(<App/>)

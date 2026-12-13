// Private orchestration endpoint. Compiler and browser run in the separate networkless verifier.
import {createServer} from 'node:http'
import {timingSafeEqual} from 'node:crypto'
import {inspect} from '../queue.mjs'
import {engineer,requestData,streamModel} from '../engine.mjs'
import {shell} from '../frame-html.mjs'
import {validateFiles} from '../check.mjs'
const env=process.env
function packagePage(app,id){
 const data=Buffer.from(JSON.stringify(app.artifact)).toString('base64')
 const html=Buffer.from(shell()).toString('base64')
 return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}iframe{width:100%;height:100dvh;display:block;border:0}</style><iframe sandbox="allow-scripts" title="应用"></iframe><script>
 const f=document.querySelector('iframe'),channel=new MessageChannel(),decode=t=>new TextDecoder().decode(Uint8Array.from(atob(t),c=>c.charCodeAt(0)))
 let db;try{db=indexedDB.open('studio-${id}',1)}catch{}
 if(db)db.onupgradeneeded=()=>db.result.createObjectStore('state')
 const show=(storage={})=>{f.onload=()=>f.contentWindow.postMessage({...JSON.parse(decode('${data}')),storage},'*',[channel.port2]);f.srcdoc=decode('${html}')}
 if(!db)show();else{db.onerror=()=>show()
 db.onsuccess=()=>{const read=db.result.transaction('state').objectStore('state').get('data');read.onsuccess=()=>show(read.result);read.onerror=()=>show()
 channel.port1.onmessage=({data})=>{if(typeof data.value==='string'&&data.value.length<=65536)db.result.transaction('state','readwrite').objectStore('state').put(JSON.parse(data.value),'data')}}
 } </script>`
}
export async function build(task,call,signal){
 const {prompt,files}=task
 if(inspect(prompt).length)throw Error('clarification required')
 if(files)validateFiles(files)
 const base=files?{header:{type:'source'},files}:null
 const app=await engineer({input:requestData(prompt,base,null),base,call,signal,event(){},emit(){}})
 const {createHash}=await import('node:crypto')
 const id=createHash('sha256').update(JSON.stringify(app.files)).digest('hex')
 return {verified:true,files:app.files,html:packagePage(app,id)}
}
if(env.RUNTIME_TOKEN&&env.RUNTIME_TOKEN.length>=32&&env.CHECK_SOCKET){
 let busy=false
 createServer(async(req,res)=>{
 const send=(code,v)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(v))}
 const a=Buffer.from(req.headers.authorization||''),b=Buffer.from('Bearer '+env.RUNTIME_TOKEN)
 if(req.method!=='POST'||a.length!==b.length||!timingSafeEqual(a,b))return send(403,{})
 if(busy)return send(429,{})
 busy=true
 try{
 let raw='';req.setEncoding('utf8')
 for await(const part of req){raw+=part;if(raw.length>350000)throw Error()}
 const task=JSON.parse(raw)
 if(typeof task.prompt!=='string'||!task.prompt.trim()||task.prompt.length>1200)throw Error()
 if(req.url==='/inspect')return send(200,{allow:!inspect(task.prompt).length})
 if(req.url!=='/build')return send(404,{})
 const signal=AbortSignal.timeout(510000)
 let tokens=0
 const result=await build(task,async(messages,round,delta)=>{
 const usage=await streamModel({url:'https://tokenhub.tencentmaas.com/v1',apiKey:env.HY_KEY,model:env.HY_ENDPOINT,signal,messages,delta,maxTokens:round?2500:14500})
 tokens+=usage.prompt_tokens+usage.completion_tokens
 if(usage.truncated)throw Error()
 },signal)
 send(200,{...result,tokens})
 }catch{send(422,{verified:false})}finally{busy=false}
 }).listen(9000)
}

import {build} from './runtime.mjs'
import {chromium} from 'playwright-core'
const result=await build({prompt:'制作一个点击计数器'},async(m,r,send)=>{
 if(r)throw Error('unexpected repair')
 send('计数器\n点击计数\n@@check Votes 0|Votes 1\n@@App.tsx\nfunction App(){const [n,inc]=React.useState(0);return <button onClick={()=>inc(n+1)}>Votes {n}</button>}\n@@style.css\nbutton{color:green}')
},new AbortController().signal)
const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'})
try{
 const page=await browser.newPage()
 page.setDefaultTimeout(5000)
 await page.setContent('<iframe sandbox="allow-scripts"></iframe>')
 await page.locator('iframe').evaluate((f,doc)=>f.srcdoc=doc,result.html)
 const app=page.frameLocator('iframe').frameLocator('iframe')
 await app.getByText('Votes 0').click()
 await app.getByText('Votes 1').waitFor()
 console.log('PASS isolated production preview')
}finally{await browser.close()}

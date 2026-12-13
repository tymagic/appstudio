import {DatabaseSync} from 'node:sqlite'
import {writeFileSync,rmSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
const marker='/tmp/studio-drain'
const db=new DatabaseSync(process.env.DB||'/data/studio.db',{readOnly:true})
try{
 writeFileSync(marker,String(Date.now()))
 const until=Date.now()+720000
 do{
 await sleep(750)
 if(!db.prepare("SELECT 1 FROM runs WHERE status='进行中' LIMIT 1").get()){
 console.log('No in-flight runs. Ready for deployment.')
 process.exit(0)
 }
 }while(Date.now()<until)
 throw Error('Jobs still running. Deployment cancelled.')
}catch(err){rmSync(marker,{force:true});throw err}

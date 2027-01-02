import {randomBytes,createHmac} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'

export function relayAddress(url) {
  if(typeof url!=='string'||url.length>160||!/^https:\/\/(?:[a-z0-9][a-z0-9-]{0,61}[a-z0-9]?\.)+[a-z]{2,24}$/.test(url))throw Error('relay')
  return url+'/d/'+randomBytes(24).toString('base64url')
}

const gateway='https://desklink-taiyiang.pages.dev'
function signedHeaders(key,endpoint,body){
  const stamp=Date.now().toString(),nonce=randomBytes(16).toString('hex')
  const signature=createHmac('sha256',key).update(['desklink-pc-v1',stamp,nonce,endpoint,body||''].join('\n')).digest('hex')
  return {'x-desklink-proof':[stamp,nonce,signature].join('.')}
}
export async function linkRelay({origin,key,local,signal,onLost,onDelivered,persistent=false,pages=false,transport=fetch}){
  if(!/^[A-Za-z0-9_-]{32,128}$/.test(key||'')||!/^http:\/\/127\.0\.0\.1:\d+$/.test(local))throw Error('relay')
  // Only the pinned Pages service receives short-lived per-request proofs.
  // No bearer key is sent to Pages. Custom relays retain their original API.
  const alternate=pages?phoneRelay(origin,true):null
  let viaPages=!!alternate
  async function control(path,data){
    const payload=data&&JSON.stringify(data)
    const endpoint=new URL(origin).pathname+'/'+path
    const attempts=alternate?2:1
    for(let attempt=0;attempt<attempts;attempt++){
      const usePages=viaPages
      const timeout=AbortSignal.timeout(path==='wait'?22000:path==='close'?1800:alternate?5000:9000)
      try{
        const url=usePages?gateway+'/pc'+endpoint:origin+'/'+path
        const auth=usePages?signedHeaders(key,endpoint,payload):{authorization:'Bearer '+key}
        const res=await transport(url,{method:'POST',redirect:'error',headers:{...auth,'content-type':'application/json'},
          body:payload,signal:path==='close'?timeout:AbortSignal.any([signal,timeout])})
        if(res.status===403&&!usePages)throw Error('relay-key')
        if(res.status===204)return
        if(res.status!==200||path!=='wait'){await res.body?.cancel();throw Error('network')}
        const chunks=[]
        let size=0
        for await(const buf of res.body){
          if((size+=buf.length)>355000)throw Error('size')
          chunks.push(buf)
        }
        const job=JSON.parse(Buffer.concat(chunks))
        if(!['pair','state','page','chat','send','disconnect'].includes(job?.path)||typeof job.body!=='string'||
          typeof job.id!=='string'||!/^[a-f0-9-]{36}$/.test(job.id))throw Error('invalid')
        return job
      }catch(e){
        if(e.message==='relay-key'||(signal.aborted&&path!=='close')||!alternate)throw e
        viaPages=!usePages
        if(attempt+1===attempts)throw e
      }
    }
  }
  const close=()=>void control('close').catch(()=>{})
  await control('open')
  if(signal.aborted){close();return}
  signal.addEventListener('abort',close,{once:true})
  async function run(){
    let since=Date.now()
    while(!signal.aborted){
      try{
        const job=await control('wait')
        since=Date.now()
        if(!job||signal.aborted)continue
        const response=await fetch(local+'/'+job.path,{method:'POST',redirect:'error',signal,
          headers:{'x-desklink-client':['android-v3','android-v2'].includes(job.version)?job.version:'android-v1','content-type':'application/octet-stream'},
          body:Buffer.from(job.body,'base64')})
        const body=response.ok?Buffer.from(await response.arrayBuffer()).toString('base64'):''
        await control('reply',{id:job.id,ok:response.ok,status:response.status,body})
        if(response.headers.get('x-desklink-closed')==='1')onDelivered?.()
      }catch(error){
        if(signal.aborted)return
        if(error.message==='relay-key'){onLost('relay-key');return}
        if(!persistent&&Date.now()-since>90000){onLost('network');return}
        await delay(Date.now()-since>90000?8000:1200,undefined,{signal}).catch(()=>{})
      }
    }
  }
  void run().catch(()=>onLost('network'))
}

// Only allow the exact fixed origin and a server-generated room.
export function phoneRelay(relay,usePages=false){
  if(!usePages)return relay
  const url=new URL(relay)
  if(url.origin!=='https://desklink-relay.tai-yang.workers.dev'||url.username||url.password||url.search||url.hash||
      !/^\/d\/[a-zA-Z0-9_-]{32}$/.test(url.pathname))throw Error('relay')
  return 'https://desklink-taiyiang.pages.dev'+url.pathname
}

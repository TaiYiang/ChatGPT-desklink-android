// Single-owner relay. Ciphertext is held only while two requests rendezvous.
const route=/^\/d\/([a-zA-Z0-9_-]{32})\/(open|wait|reply|close|pair|state|page|chat|send|disconnect)$/
const response=(code,body=null,type='text/plain')=>new Response(body,{status:code,headers:{
  'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
const privateOps=new Set(['open','wait','reply','close'])
const bytes=new TextEncoder()
async function read(request,max){
  const reader=request.body?.getReader()
  if(!reader)return new Uint8Array()
  const chunks=[]
  let n=0
  for(;;){
    const {value,done}=await reader.read()
    if(done)break
    if((n+=value.length)>max){await reader.cancel();throw Error('size')}
    chunks.push(value)
  }
  const result=new Uint8Array(n)
  let at=0
  for(const part of chunks){result.set(part,at);at+=part.length}
  return result
}
// Verify signatures here, where the relay secret already lives. Pages only
// handles opaque ciphertext and proofs for the exact operation and body.
async function signedDesktop(request,env,url,op){
  const proof=request.headers.get('x-desklink-proof')||''
  const match=/^(\d{13})\.([0-9a-f]{32})\.([0-9a-f]{64})$/.exec(proof)
  if(url.hostname!=='relay.internal'||!match||Math.abs(Date.now()-Number(match[1]))>90000)return null
  const data=await read(request,op==='reply'?120000:0)
  const key=await crypto.subtle.importKey('raw',bytes.encode(env.DESKLINK_RELAY_KEY),{name:'HMAC',hash:'SHA-256'},false,['verify'])
  const prefix=bytes.encode(['desklink-pc-v1',match[1],match[2],url.pathname,''].join('\n'))
  const input=new Uint8Array(prefix.length+data.length)
  input.set(prefix);input.set(data,prefix.length)
  const sig=Uint8Array.from(match[3].match(/../g),b=>parseInt(b,16))
  if(!await crypto.subtle.verify('HMAC',key,sig,input))return null
  return new Request(url.toString(),{method:'POST',headers:{'x-verified-nonce':match[2]},body:data})
}
function base64(data){
  let raw=''
  for(let i=0;i<data.length;i+=8192)raw+=String.fromCharCode(...data.subarray(i,i+8192))
  return btoa(raw)
}
export default {
  async fetch(request,env){
    const url=new URL(request.url)
    if(!/^[a-zA-Z0-9_-]{32,128}$/.test(env.DESKLINK_RELAY_KEY||''))return response(503)
    if(request.method==='GET'&&url.pathname==='/healthz')return response(200,'desklink-ok\n')
    const match=route.exec(url.pathname)
    if(url.search||request.method!=='POST'||!match)return response(404)
    const op=match[2]
    const headers=new Headers(request.headers)
    headers.delete('authorization');headers.delete('x-verified-nonce')
    let verified
    if(privateOps.has(op)&&request.headers.has('x-desklink-proof')){
      try{verified=await signedDesktop(request,env,url,op)}catch{return response(400)}
      if(!verified)return response(403)
    }else if(privateOps.has(op)){
      const a=bytes.encode(request.headers.get('authorization')||''),b=bytes.encode('Bearer '+env.DESKLINK_RELAY_KEY)
      if(a.length!==b.length||!crypto.subtle.timingSafeEqual(a,b))return response(403)
    }else if(!['android-v2','android-v3'].includes(request.headers.get('x-desklink-client'))||request.headers.get('content-type')!=='application/octet-stream')return response(403)
    const stub=env.ROOMS.get(env.ROOMS.idFromName('desklink'))
    return stub.fetch(verified||new Request(request,{headers}))
  }
}
function deferred(ms,timeout){
  let finish
  const promise=new Promise(resolve=>{finish=resolve})
  const timer=setTimeout(()=>finish(timeout),ms)
  return {promise,resolve:value=>{clearTimeout(timer);finish(value)}}
}
export class Relay {
  constructor(){this.rooms=new Map();this.nonces=new Map()}
  drop(name,r){
    r.wait?.resolve(response(410));r.job?.pending.resolve(response(410))
    this.rooms.delete(name)
  }
  dispatch(r){
    if(!r.wait||!r.job||r.job.taken)return
    r.job.taken=true
    r.wait.resolve(response(200,JSON.stringify(r.job.envelope),'application/json'));r.wait=null
  }
  async fetch(request){
    try{
      const [,name,op]=route.exec(new URL(request.url).pathname)
      const nonce=request.headers.get('x-verified-nonce')
      if(nonce){
        const time=Date.now()
        for(const [key,until] of this.nonces){if(until>time)break;this.nonces.delete(key)}
        if(this.nonces.has(nonce)||this.nonces.size>30000)return response(403)
        this.nonces.set(nonce,time+181000)
      }
      const data=await read(request,op==='reply'?120000:privateOps.has(op)?0:op==='send'?262144:16384)
      for(const [key,r] of this.rooms)if(Date.now()>=r.until)this.drop(key,r)
      let r=this.rooms.get(name)
      if(op==='close'){if(r)this.drop(name,r);return response(204)}
      if(op==='open'||op==='wait'){
        if(!r){
          if(this.rooms.size>=16)return response(429)
          r={};this.rooms.set(name,r)
        }
        r.until=Date.now()+60000
        if(op==='open')return response(204)
        r.wait?.resolve(response(204))
        const wait=r.wait=deferred(15000,response(204))
        this.dispatch(r)
        try{return await wait.promise}finally{if(r.wait===wait)r.wait=null}
      }
      if(!r)return response(404)
      if(op==='reply'){
        const answer=JSON.parse(new TextDecoder().decode(data))
        if(!r.job?.taken||r.job.envelope.id!==answer.id)return response(410)
        const body=Uint8Array.from(atob(answer.body),ch=>ch.charCodeAt(0))
        if(body.length>85000)return response(400)
        const status=[400,403,404,409,410,426,429,503].includes(answer.status)?answer.status:403
        r.job.pending.resolve(answer.ok&&body.length>=28?response(200,body,'application/octet-stream'):response(status))
        r.job=null
        return response(204)
      }
      if(data.length<28)return response(400)
      if(r.job)return response(429)
      const envelope={id:crypto.randomUUID(),path:op,body:base64(data),version:request.headers.get('x-desklink-client')}
      const job=r.job={envelope,pending:deferred(11000,response(504))}
      this.dispatch(r)
      try{return await job.pending.promise}finally{if(r.job===job)r.job=null}
    }catch{return response(400)}
  }
}

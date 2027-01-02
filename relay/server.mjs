// Small, single-owner HTTPS rendezvous service. Mount behind TLS on a dedicated hostname.
// No filesystem, desktop SDK, chat storage or outbound sockets on the relay.
import { createServer } from 'node:http'
import { randomUUID, timingSafeEqual } from 'node:crypto'
import { pathToFileURL } from 'node:url'

export function createRelay(key,{waitMs=15000,replyMs=11000}={}){
  if(typeof key!=='string'||!/^[A-Za-z0-9_-]{32,128}$/.test(key))throw Error('Set DESKLINK_RELAY_KEY to a random 32-128 character base64url value')
  const auth=Buffer.from('Bearer '+key)
  const rooms=new Map()
  function end(res,status,body='',type='text/plain'){
    if(!res.destroyed&&!res.writableEnded)res.writeHead(status,{'cache-control':'no-store','content-type':type,'x-content-type-options':'nosniff'}).end(body)
  }
  async function body(req,max){
    let size=0
    const chunks=[]
    for await(const chunk of req){
      size+=chunk.length
      if(size>max)throw Error('size')
      chunks.push(chunk)
    }
    return Buffer.concat(chunks)
  }
  function dispatch(room){
    if(!room.wait||!room.job||room.job.taken)return
    const {res,timer}=room.wait
    clearTimeout(timer);room.wait=null
    const job=room.job
    job.taken=true
    end(res,200,JSON.stringify({id:job.id,path:job.path,version:job.version,body:job.data.toString('base64')}),'application/json')
  }
  function drop(name,room){
    if(room.wait){clearTimeout(room.wait.timer);end(room.wait.res,410)}
    if(room.job){clearTimeout(room.job.timer);end(room.job.res,410)}
    rooms.delete(name)
  }
  async function handle(req,res){
    if(req.method==='GET'&&req.url==='/healthz')return end(res,200,'desklink-ok\n')
    const m=/^\/d\/([A-Za-z0-9_-]{32})\/(open|wait|reply|close|pair|state|page|chat|send|disconnect)$/.exec(req.url)
    if(req.method!=='POST'||!m)return end(res,404)
    const [,name,path]=m
    let room=rooms.get(name)
    if(['open','wait','reply','close'].includes(path)){
      const header=Buffer.from(req.headers.authorization||'')
      if(header.length!==auth.length||!timingSafeEqual(header,auth))return end(res,403)
      const raw=await body(req,path==='reply'?120000:0)
      room=rooms.get(name)
      if(path==='close'){if(room)drop(name,room);return end(res,204)}
      if(path==='reply'){
        const result=JSON.parse(raw.toString())
        if(!room?.job?.taken || result.id!==room.job.id)return end(res,410)
        const data=Buffer.from(result.body,'base64')
        const job=room.job;room.job=null;clearTimeout(job.timer)
        const status=[400,403,404,409,410,426,429,503].includes(result.status)?result.status:403
        end(job.res,result.ok&&data.length>=28?200:status,data,'application/octet-stream')
        return end(res,204)
      }
      if(!room){
        if(rooms.size>=16)return end(res,429)
        room={};rooms.set(name,room)
      }
      room.until=Date.now()+60000
      if(path==='open')return end(res,204)
      if(room.wait){clearTimeout(room.wait.timer);end(room.wait.res,204)}
      const timer=setTimeout(()=>{room.wait=null;end(res,204)},waitMs)
      room.wait={res,timer}
      res.on('close',()=>{if(room.wait?.res===res){room.wait=null;clearTimeout(timer)}})
      dispatch(room)
      return
    }
    if(!room || room.until<Date.now())return end(res,404)
    if(!['android-v1','android-v2','android-v3'].includes(req.headers['x-desklink-client'])||req.headers['content-type']!=='application/octet-stream')return end(res,403)
    const data=await body(req,path==='send'?262144:16384)
    if(data.length<28 || rooms.get(name)!==room)return end(res,400)
    if(room.job)return end(res,429)
    const timer=setTimeout(()=>{room.job=null;end(res,504)},replyMs)
    room.job={id:randomUUID(),path,data,res,timer,version:req.headers['x-desklink-client']}
    res.on('close',()=>{if(room.job?.res===res){room.job=null;clearTimeout(timer)}})
    dispatch(room)
  }
  const server=createServer({maxHeaderSize:8192,requestTimeout:10000,headersTimeout:6000},(req,res)=>{
    handle(req,res).catch(()=>end(res,400))
  })
  server.maxConnections=100
  server.setTimeout(25000,s=>s.destroy())
  const clean=setInterval(()=>{for(const [name,room] of rooms)if(Date.now()>room.until)drop(name,room)},10000)
  clean.unref()
  server.on('close',()=>clearInterval(clean))
  return server
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const server=createRelay(process.env.DESKLINK_RELAY_KEY)
  const address=process.env.DESKLINK_CONTAINER==='1'?'0.0.0.0':'127.0.0.1'
  server.listen(Number(process.env.PORT||8787),address,()=>console.log('DeskLink relay ready behind HTTPS'))
}

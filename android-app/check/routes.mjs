// Mock over loopback by default. Explicit --lan uses this host's own WLAN
// address. Explicit --live uses an empty relay room, never a real catalog.
import {createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {join} from 'node:path'
import {createChannel} from '../../desktop-connect/channel.mjs'
import {linkRelay,phoneRelay,relayAddress} from '../../desktop-connect/relay.mjs'
import assert from 'node:assert/strict'

const live=process.argv[2]==='--live'
const lan=process.argv[2]==='--lan'?process.argv[3]:null
const mock=!live&&!lan
const mode=live?(process.argv.includes('--worker')?'live-worker':'live'):lan?(process.argv[4]||'lan'):'mock'
const origin=live?relayAddress('https://desklink-relay.tai-yang.workers.dev'):null
const mobile=live?phoneRelay(origin,true):lan?null:'https://desklink-taiyiang.pages.dev/d/0123456789abcdef0123456789abcdef'
const controller=new AbortController()
let pending=0,reachable=0,contact=0,dropped=false,proxy,reader,closed
const channel=await createChannel({pins:{intact:()=>true},persistent:true,lan,relay:mobile,
  catalog:{mode:'write',rows(){throw Error('unexpected read')}},labels:[],
  notify(e){
    if(e.phase==='pending')pending++
    if(e.phase==='reachable')reachable++
    if(e.phase==='contact')contact++
    if(e.phase==='closed')closed=e.reason
  }})
try{
  if(live){
    const chunks=[]
    for await(const chunk of process.stdin)chunks.push(chunk)
    const key=Buffer.concat(chunks).toString('ascii').trim()
    await linkRelay({origin,key,local:channel.local,signal:controller.signal,pages:true,
      onLost:()=>channel.close(),onDelivered:channel.delivered,persistent:true})
  }
  let qr=channel.invite(mobile||channel.local).url
  if(mode==='lan-system')qr=qr.replace(/\/v6\/[0-9a-f]{16}/,'')
  if(mode==='lan6')assert.ok(qr.includes('/v6/'),'No IPv6 link-local listener')
  if(mock){
    proxy=createServer(async(req,res)=>{
      if(req.url==='/healthz'){
        assert.equal(req.method,'GET')
        return res.end('desklink-ok\n')
      }
      const parts=[]
      for await(const block of req)parts.push(block)
      const result=await fetch(channel.local+req.url,{method:'POST',headers:{
        'x-desklink-client':req.headers['x-desklink-client'],'content-type':'application/octet-stream'
      },body:Buffer.concat(parts)})
      const buf=Buffer.from(await result.arrayBuffer())
      if(req.url==='/pair'&&!dropped&&result.ok){dropped=true;res.destroy();return}
      res.writeHead(result.status,{'content-type':result.headers.get('content-type')}).end(buf)
      if(result.headers.has('x-desklink-closed'))channel.delivered()
    })
    proxy.listen(0,'127.0.0.1')
    await once(proxy,'listening')
  }
  if(lan){
    assert.equal((await fetch(channel.local+'/')).status,404)
    assert.equal((await fetch(channel.local+'/healthz?extra')).status,404)
    assert.equal((await fetch(channel.local+'/healthz',{headers:{origin:'https://example.org'}})).status,404)
    assert.equal(reachable,0)
  }
  reader=spawn(join(process.env.JAVA_HOME,'bin','java.exe'),['-cp','build/interop','app.desklink.mobile.CheckRoutes',mode],
      {stdio:['pipe','inherit','inherit'],windowsHide:true,timeout:52000})
  const done=once(reader,'exit')
  reader.stdin.end(qr+'\n'+(mock?'http://127.0.0.1:'+proxy.address().port+'\n':''))
  assert.equal((await done)[0],0)
  assert.equal(pending,1)
  if(lan){
    assert.equal(contact,1)
    assert.equal(reachable,0,'LAN pairing must not depend on HTTP health probes')
  }
  if(mock)assert.equal(dropped,true)
  for(let i=0;i<60&&!closed;i++)await new Promise(resolve=>setTimeout(resolve,50))
  assert.equal(closed,'phone')
}finally{
  if(reader?.exitCode===null)reader.kill()
  controller.abort();channel.close()
  if(proxy){proxy.closeAllConnections();proxy.close()}
}

// No LAN listener or relay. A synthetic QR exercises decoding and address checks.
// The same invitation is sent over a loopback-only fixture for the transport test.
import {fixture} from './fixture.mjs'
import {createChannel} from '../../desktop-connect/channel.mjs'
import {createInterface} from 'node:readline'
import {spawn} from 'node:child_process'
import {join} from 'node:path'
import {once} from 'node:events'
import QRCode from 'qrcode'
import {createRelay} from '../../relay/server.mjs'
import {linkRelay,relayAddress} from '../../desktop-connect/relay.mjs'
import {createServer as https} from 'node:https'
import {createServer as http} from 'node:http'
import {readFileSync,mkdtempSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {createConversations} from '../../desktop-connect/conversations.mjs'
import {randomBytes} from 'node:crypto'

const tls=process.argv.includes('--tls')
const direct=process.argv.includes('--direct')
let pairs=0
const controller=new AbortController()
let server,relay,origin,secret
if(tls){
    secret=randomBytes(32).toString('base64url')
    relay=createRelay(secret)
    server=https({key:readFileSync(process.env.DL_TEST_KEY),cert:readFileSync(process.env.DL_TEST_CERT)},
        (req,res)=>relay.emit('request',req,res))
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    origin=relayAddress('https://relay.example.org').replace('https://relay.example.org','https://localhost:'+server.address().port)
}
let match,closed
// Give one fixture row a real receipt path backed by an isolated fake desktop.
const data=fixture()
const tmp=mkdtempSync(join(tmpdir(),'desklink-interop-'))
const thread=randomUUID(),queued=randomUUID(),log=join(tmp,'rollout-'+thread+'.jsonl')
writeFileSync(log,[{type:'session_meta',payload:{id:thread}},{type:'event_msg',timestamp:new Date().toISOString(),
    payload:{thread_id:thread,turn_id:randomUUID(),type:'task_started'}}].map(v=>JSON.stringify(v)).join('\n')+'\n')
let recalled=0
const chat=createConversations({items:[{id:thread}],mode:'write',signal:controller.signal,
    pins:{intact:()=>true,locate:()=>({file:log,info:statSync(log)})},
    queue:async()=>({state:'queued',queuedMessageId:queued}),
    desktop:{alive:()=>true,recall:async(id,q,allowed)=>{
        if(id!==thread||q!==queued||!allowed())throw Error('wrong receipt')
        recalled++;return 'recalled'
    }}})
const handle=data.catalog.handle.bind(data.catalog)
data.catalog.handle=async(path,arg,valid)=>arg.number===240?
    {...await chat.handle(path,{...arg,number:1},valid),number:240}:handle(path,arg,valid)
const channel=await createChannel({...data,relay:origin,notify:e=>{if(e.phase==='pending')match=e.match;if(e.phase==='closed')closed=e.reason}})
// Simulate the first successful pairing response being lost. The Java client
// must recover with its phone key and cannot consume a second invitation.
let proxy,dropped=false
if(!tls){
    proxy=http(async (req,res)=>{
        if(req.url==='/pair')pairs++
        if(direct&&req.url==='/healthz'){res.destroy();return}
        const chunks=[]
        for await(const chunk of req)chunks.push(chunk)
        const reply=await fetch(channel.local+req.url,{method:'POST',body:Buffer.concat(chunks),
            headers:{'content-type':'application/octet-stream','x-desklink-client':req.headers['x-desklink-client']}})
        const body=Buffer.from(await reply.arrayBuffer())
        if(req.url==='/pair'&&!dropped&&reply.ok){dropped=true;res.destroy();return}
        res.writeHead(reply.status,{'content-type':reply.headers.get('content-type'),'content-length':body.length}).end(body)
    })
    proxy.listen(0,'127.0.0.1')
    await once(proxy,'listening')
}
let child
const timer=setTimeout(()=>{channel.close();child?.kill()},22000)
try{
    if(tls)await linkRelay({origin,key:secret,signal:controller.signal,local:channel.local,onDelivered:channel.delivered,persistent:true,onLost:()=>channel.close()})
    const qr=channel.invite(origin||channel.local).url.replace(origin?'desklink+'+origin:channel.local,'desklink://192.168.1.5:55001')
    const png=await QRCode.toBuffer(qr,{width:480,margin:4,errorCorrectionLevel:'M'})
    child=spawn(join(process.env.JAVA_HOME,'bin','java.exe'),[
        ...(tls?['-Djavax.net.ssl.trustStore='+process.env.DL_TEST_TRUST,'-Djavax.net.ssl.trustStorePassword=fixture123','-Djava.net.preferIPv4Stack=true']:[]),
        '-cp','build/interop;libs/core-3.5.3.jar','app.desklink.mobile.Interop'
    ],{windowsHide:true,stdio:['pipe','pipe','inherit']})
    const done=once(child,'exit')
    const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
    child.stdin.write(png.toString('base64')+'\n'+(origin||(direct?'direct\n':'http://127.0.0.1:')+proxy.address().port)+'\n')
    const result=(await lines.next()).value
    if((!tls&&(!dropped||pairs!==1))||!match||match!==result||!channel.approve(result))throw Error('pair')
    child.stdin.write('approved\n')
    if((await lines.next()).value!=='read')throw Error('read')
    if(!tls)channel.revoke()
    child.stdin.write(tls?'phone\n':'desktop\n')
    if((await lines.next()).value!=='revoked')throw Error('revoke')
    for(let i=0;i<40&&!closed;i++)await new Promise(resolve=>setTimeout(resolve,25))
    if(closed!==(tls?'phone':'stopped'))throw Error('no acknowledgement')
    controller.abort()
    channel.close()
    if(server){server.closeAllConnections();server.close()}
    if(proxy){proxy.closeAllConnections();proxy.close()}
    child.stdin.end('stopped\n')
    if((await lines.next()).value!=='PASS'||(await done)[0]!==0)throw Error('stop')
    if(recalled!==1)throw Error('recall count')
    console.log('PASS: pending queue, withdrawal, duplicate, fresh ticket')
    console.log(tls?'HTTPS relay':direct?'Wi-Fi transport, lost pair reply recovered once via HTTP':'Direct loopback with first pair response dropped')
    console.log('PASS: desktop QR, Java camera decoder, address validation, pending, approval, multi-page sync, groups, rejoin, encrypted chat, three-chunk PNG, UTF-8 document, duplicate, reply, model switch, compact, isolation and stop')
}finally{
    rmSync(log,{force:true})
    rmSync(tmp,{recursive:true,force:true})
    if(proxy?.listening){proxy.closeAllConnections();proxy.close()}
    clearTimeout(timer)
    controller.abort()
    if(server){server.closeAllConnections();server.close()}
    channel.close()
    if(child&&child.exitCode===null)child.kill()
}

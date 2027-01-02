import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {materialize,uploadStore,queueImage} from '../desktop-connect/uploads.mjs'
import {createConversations} from '../desktop-connect/conversations.mjs'
import {linkRelay,relayAddress} from '../desktop-connect/relay.mjs'
import pages from '../cloudflare/pages/public/_worker.js'
import worker,{Relay} from '../cloudflare/worker.mjs'

const hash=b=>createHash('sha256').update(b).digest('hex')
const part=(id,b,name='notes.txt')=>({id,name,op:'upload',size:b.length,offset:0,part:b.toString('base64url')})
const owner={},id=randomUUID(),bytes=Buffer.from('一段文字')
test('uploads require the right pairing, contiguous parts, file type, size, hash and TTL',()=>{
  let time=1000
  const store=uploadStore(()=>time)
  const item=part(id,bytes)
  for(const name of ['../x.txt','D:\\x.txt','tmp.exe','.config.txt','x.txt:ads','a.js'])
    assert.equal(store.put(owner,{...item,name}),undefined)
  assert.equal(store.put(owner,{...item,size:13000000}),undefined)
  assert.equal(store.put(owner,{...item,offset:2}),undefined)
  assert.equal(store.put(owner,item),bytes.length)
  assert.equal(store.take({},id,hash(bytes)),undefined)
  assert.equal(store.take(owner,id,'f'.repeat(64)),undefined)
  store.put(owner,{...item,name:'fake.jpg'})
  assert.equal(store.take(owner,id,hash(bytes)),undefined)
  store.put(owner,item)
  time+=90001
  assert.equal(store.take(owner,id,hash(bytes)),undefined)
  store.put(owner,item)
  assert.equal(store.take(owner,id,hash(bytes)).text,bytes.toString())
  assert.equal(store.take(owner,id,hash(bytes)),undefined)
})
test('attachments commit only once and keep the original conversation and caption',async()=>{
  const control=new AbortController()
  const chat=createConversations({items:[{id,event:'completed'},{id:randomUUID(),event:'completed'}],pins:{intact:()=>true},mode:'write',demo:true,signal:control.signal})
  const run=(path,data)=>chat.handle(path,data,()=>true)
  const {ticket}=await run('chat',{number:1})
  const upload={...part(id,bytes),number:1,ticket}
  assert.equal((await run('send',{...upload,ticket:'bad'})).result,'blocked')
  assert.equal((await run('send',upload)).offset,bytes.length)
  const message={number:1,id,text:'说明',ticket,attachment:hash(bytes)}
  const other=await run('chat',{number:2})
  assert.equal((await run('send',{...message,number:2,ticket:other.ticket})).receipt,'not-submitted')
  assert.equal((await run('send',message)).receipt,'queued')
  assert.equal((await run('send',message)).receipt,'queued')
  assert.equal((await run('chat',{number:1})).messages.filter(m=>m.text.includes('一段文字')&&m.text.includes('说明')).length,1)
  assert.equal((await run('chat',{number:2})).messages.length,2)
  control.abort()
})
test('read only, revoked, interrupted and expired uploads never commit',async()=>{
  const ctl=new AbortController()
  let now=1
  const params={items:[{id,event:'completed'}],pins:{intact:()=>true},demo:true,signal:ctl.signal,now:()=>now}
  const read=createConversations({...params,mode:'read'})
  const call=(c,path,args={})=>c.handle(path,{number:1,...args},()=>true)
  assert.equal((await call(read,'send',part(id,bytes))).result,'blocked')
  const c=createConversations({...params,mode:'write'})
  const {ticket}=await call(c,'chat')
  const msg={ticket,...part(id,bytes)}
  await assert.rejects(c.handle('send',{...msg,number:1},()=>false))
  now+=46000
  assert.equal((await call(c,'send',msg)).result,'blocked')
  const fresh=await call(c,'chat')
  await call(c,'send',{...msg,ticket:fresh.ticket})
  ctl.abort()
  await assert.rejects(call(c,'send',{text:'',ticket:fresh.ticket,id,attachment:hash(bytes)}))
})
test('native image queue targets one existing thread and never retries an uncertain submission',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'desklink-test-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const file=await materialize(id,{bytes,name:'文件.png',image:true},'检查图片',{folder:dir})
  assert.deepEqual(await readFile(file.image),bytes)
  const calls=[]
  const connect=()=>({init(){},stop(){},call(method,args){
    calls.push(method);assert.equal(args.threadId,id);assert.equal(args.input[0].type,'localImage')
    assert.equal(args.input[0].path,file.image);assert.ok(args.input[1].text.endsWith('检查图片'))
    return {queuedSubmission:{id:randomUUID(),clientUserMessageId:args.clientUserMessageId}}
  }})
  const req={threadId:id,id:randomUUID(),image:file.image,text:file.text,beforeSubmit:()=>true}
  assert.equal((await queueImage(connect,req)).state,'queued')
  assert.equal((await queueImage(connect,{...req,beforeSubmit:()=>false})).state,'not-submitted')
  assert.equal((await queueImage(()=>({...connect(),call(){calls.push('lost');throw Error()}}),req)).state,'unconfirmed')
  assert.deepEqual(calls,['thread/queue/add','lost'])
  await file.discard();assert.deepEqual(await readdir(dir),[])
})
const origin=relayAddress('https://desklink-relay.tai-yang.workers.dev')
test('Pages passes a one-time proof to its bound worker, with no long-lived relay key',async()=>{
  const key=randomBytes(32).toString('hex')
  const room=new Relay()
  const env={DESKLINK_RELAY_KEY:key,ROOMS:{idFromName:s=>s,get:()=>room}}
  const binding={RELAY:{fetch:req=>worker.fetch(req,env)}}
  const ctl=new AbortController()
  let seen=false
  const transport=async(url,init)=>{
    assert.equal(init.headers.authorization,undefined)
    assert.ok(!JSON.stringify(init.headers).includes(key))
    const invoke=path=>pages.fetch(new Request(path,init),binding)
    if(url.endsWith('/open')){
      const ok=await invoke(url)
      assert.equal(ok.status,204)
      assert.equal((await invoke(url)).status,403)
      assert.equal((await invoke(url.replace('/open','/close'))).status,403)
      seen=true
      return ok
    }
    if(url.endsWith('/wait')){ctl.abort();return new Response(null,{status:204})}
    return invoke(url)
  }
  await linkRelay({origin,key,local:'http://127.0.0.1:23456',signal:ctl.signal,pages:true,transport,onLost:()=>assert.fail()})
  assert.ok(seen)
})
test('desktop fails over from Pages to Workers and back without sending the bearer to Pages',async()=>{
  const key=randomBytes(32).toString('hex'),ctl=new AbortController(),log=[]
  const transport=async(url,opts)=>{
    const via=url.includes('.pages.dev/')
    assert.equal(opts.headers.authorization,via?undefined:'Bearer '+key)
    const op=url.split('/').at(-1)
    log.push((via?'pages':'worker')+'/'+op)
    if(op==='open'&&via||op==='wait'&&!via)throw Error('network')
    if(op==='wait')ctl.abort()
    return new Response(null,{status:204})
  }
  await linkRelay({origin,key,signal:ctl.signal,local:'http://127.0.0.1:23456',pages:true,transport,onLost:()=>assert.fail()})
  await new Promise(r=>setImmediate(r))
  assert.deepEqual(log,['pages/open','worker/open','worker/wait','pages/wait','pages/close'])
})

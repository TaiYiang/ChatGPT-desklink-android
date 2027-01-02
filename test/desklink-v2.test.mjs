import test from 'node:test'
import assert from 'node:assert/strict'
import {createCipheriv,createDecipheriv,randomBytes,randomUUID} from 'node:crypto'
import {appendFileSync,statSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {createRelay} from '../relay/server.mjs'
import {createChannel,projectLabels} from '../desktop-connect/channel.mjs'
import {createConversations} from '../desktop-connect/conversations.mjs'
import {createDemoIndex} from '../desktop-connect/demo.mjs'
import {createReader,activity} from '../desktop-connect/activity.mjs'
import {linkRelay,relayAddress} from '../desktop-connect/relay.mjs'

function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'desklink-fixture-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const id=randomUUID(),file=join(dir,'rollout-'+id+'.jsonl')
  const turn=randomUUID(),locate=()=>({file,info:statSync(file)})
  const add=(type,props={})=>appendFileSync(file,JSON.stringify({type:'event_msg',timestamp:new Date().toISOString(),
    payload:{thread_id:id,turn_id:turn,type,...props}})+'\n')
  function item(type,text,phase){
    add('item_completed',{item:{type,phase,content:[{type:'Text',text}]}})
  }
  writeFileSync(file,JSON.stringify({type:'session_meta',payload:{id}})+'\n')
  add('task_started')
  item('UserMessage','你好')
  item('Reasoning','private')
  item('CommandExecution','private')
  item('AgentMessage','进度','commentary')
  return {id,file,add,item,turn,locate}
}
test('selected text projection updates incrementally and drops unrelated records',async t=>{
  const f=fixture(t),read=createReader(f.id,true)
  const a=await read(f.locate())
  assert.equal(activity(a),'recent')
  assert.equal(activity(a,a.at+45000),'started')
  assert.deepEqual(a.messages.map(m=>m.text),['你好','进度'])
  assert.deepEqual((await createReader(f.id)(f.locate())).messages,[])
  assert.equal((await createReader(randomUUID(),true)(f.locate())).event,'unknown')
  f.item('AgentMessage','完成','final_answer')
  f.add('task_complete')
  const b=await read(f.locate())
  assert.equal(b.event,'completed')
  assert.deepEqual(b.messages.map(m=>m.role),['user','progress','assistant'])
  appendFileSync(f.file,'{"type":"event_msg","payload":{"type":"task_started",')
  assert.equal((await read(f.locate())).partial,true)
  appendFileSync(f.file,'"turn_id":"'+randomUUID()+'"}}\n')
  assert.equal((await read(f.locate())).event,'started')
  f.add('task_complete')
  assert.equal((await read(f.locate())).event,'unknown')
})
test('encrypted relay carries only selected chat and cannot grant permissions before approval', {timeout:15000},async t=>{
  const key=randomBytes(32).toString('base64url')
  const relay=createRelay(key,{waitMs:400})
  relay.listen(0,'127.0.0.1')
  await once(relay,'listening')
  const base='http://127.0.0.1:'+relay.address().port
  const origin=relayAddress('https://example.org')
  const redirect=url=>url.replace('https://example.org',base)
  const transport=(url,init)=>fetch(redirect(url),init)
  const cancel=new AbortController()
  const items=createDemoIndex().list().threads
  const pins={intact:()=>true,names:()=>items}
  const conversations=createConversations({items,pins,demo:true,mode:'write',signal:cancel.signal})
  let code
  const ch=await createChannel({pins,labels:projectLabels(items,true),relay:origin,conversations,hours:1,demo:true,
    notify:m=>{if(m.match)code=m.match}})
  t.after(()=>{cancel.abort();ch.close();relay.closeAllConnections();relay.close()})
  const opts={origin,key,local:ch.local,signal:cancel.signal,onLost:()=>assert.fail('lost'),transport}
  await assert.rejects(linkRelay({...opts,key:'x'.repeat(44)}),/relay-key/)
  await linkRelay(opts)
  const url=ch.invite(origin).url
  assert.ok(url.startsWith('desklink+'+origin+'/#'))
  const invite=Buffer.from(url.split('#')[1],'base64url'),phone=randomBytes(32)
  const post=(path,body)=>transport(origin+'/'+path,{method:'POST',body,
    headers:{'content-type':'application/octet-stream','x-desklink-client':'android-v1'}})
  async function rpc(path,args,expected=200){
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',path==='pair'?invite:phone,iv)
    cipher.setAAD(Buffer.from(path))
    const payload=path==='pair'?phone:args?Buffer.from(JSON.stringify(args)):Buffer.alloc(0)
    const body=Buffer.concat([iv,cipher.update(payload),cipher.final(),cipher.getAuthTag()])
    const res=await post(path,body)
    assert.equal(res.status,expected)
    if(expected!==200)return
    const raw=Buffer.from(await res.arrayBuffer())
    assert(!raw.includes('示例'))
    const box=createDecipheriv('aes-256-gcm',phone,raw.subarray(0,12))
    box.setAAD(body);box.setAuthTag(raw.subarray(-16))
    return {body,value:JSON.parse(Buffer.concat([box.update(raw.subarray(12,-16)),box.final()]))}
  }
  const pair=await rpc('pair')
  assert.equal(pair.value.match,code)
  await rpc('chat',{number:1},403)
  assert(ch.approve(code))
  assert.equal((await rpc('state')).value.rows[0].project,items[0].projectName)
  items[0].title='改名'
  await rpc('chat',{number:0},403)
  const detail=await rpc('chat',{number:1})
  assert.equal((await rpc('state')).value.rows[0].title,'改名')
  const args={id:randomUUID(),number:1,text:'仅第一条',ticket:detail.value.ticket}
  const outcome=await rpc('send',args)
  assert.equal(outcome.value.receipt,'queued')
  assert.equal((await post('send',outcome.body)).status,403)
  assert.equal((await rpc('send',args)).value.receipt,'queued')
  assert.equal((await rpc('send',{...args,id:randomUUID()})).value.receipt,'not-submitted')
  assert.equal((await rpc('chat',{number:1})).value.messages.filter(m=>m.text===args.text).length,1)
  assert.ok(!JSON.stringify((await rpc('chat',{number:2})).value).includes(args.text))
  assert.equal((await fetch(ch.local)).status,404)
  cancel.abort();ch.close()
  await delay(180)
  assert.equal((await post('state',Buffer.alloc(28))).status,404)
})
test('invalid relay configuration never accepts URL credentials, query, fragment, private IP or plaintext',()=>{
  for(const u of ['http://relay.example.org','https://127.0.0.1','https://token@a.com','https://a.com/d/test','https://a.com?token','https://a.com#frag','https://a.com:443'])assert.throws(()=>relayAddress(u))
})
test('send checks original ID, deduplicates concurrently and waits for the selected thread to show the user text',async t=>{
  const f=fixture(t)
  f.add('task_complete')
  const calls=[]
  let enabled=true,now=Date.now()
  const opts={items:[{id:f.id}],pins:{intact:()=>enabled,locate:f.locate},desktop:{alive:()=>true},
    now:()=>now,mode:'write',queue:async req=>{
      if(!req.beforeSubmit())return {state:'not-submitted'}
      calls.push(req.threadId)
      return {state:'queued'}
    }}
  const chats=createConversations(opts)
  const request=(path,data)=>chats.handle(path,{number:1,...data},()=>enabled)
  const form=await request('chat')
  const body={id:randomUUID(),ticket:form.ticket,text:'继续'}
  assert.equal((await request('send',{...body,ticket:'bad'})).receipt,'not-submitted')
  await Promise.all([request('send',body),request('send',body)])
  assert.deepEqual(calls,[f.id])
  const pending=await request('chat')
  assert.equal(pending.enabled,false)
  assert.equal(pending.delivery,'queued');assert.equal(pending.deliveryId,body.id)
  f.add('task_started')
  f.item('UserMessage','其他消息')
  assert.equal((await request('chat')).enabled,false)
  f.item('UserMessage','继续')
  const observed=await request('chat')
  assert.equal(observed.delivery,'observed');assert.equal(observed.deliveryId,body.id)
  assert.equal(observed.enabled,true)
  now+=60000
  assert.equal((await request('send',{...body,id:randomUUID(),ticket:observed.ticket})).receipt,'not-submitted')
  enabled=false
  await assert.rejects(request('send',body))
  assert.equal(calls.length,1)
})
test('read and status modes never enqueue and status denies transcript access',async t=>{
  const f=fixture(t)
  const opts={items:[{id:f.id}],pins:{intact:()=>true,locate:f.locate},queue:()=>assert.fail('queue')}
  for(const mode of ['read','status']){
    const c=createConversations({...opts,mode})
    await assert.rejects(c.handle('send',{number:1,text:'hi',id:randomUUID()},()=>true))
    const chat=c.handle('chat',{number:1},()=>true)
    if(mode==='read')assert.equal((await chat).enabled,false)
    else await assert.rejects(chat)
    assert.ok(!JSON.stringify(await c.status(0)).includes('你好'))
  }
})

test('long running write sessions stay usable past 500 actions without reusing old tickets',async()=>{
  const chats=createConversations({mode:'write',demo:true,items:[{id:randomUUID(),event:'completed'}],pins:{intact:()=>true}})
  const ask=(path,data={})=>chats.handle(path,{number:1,...data},()=>true)
  let first
  for(let i=0;i<502;i++){
    const {ticket}=await ask('chat')
    const request={op:'compact',id:randomUUID(),ticket}
    if(i===0)first=request
    assert.equal((await ask('send',request)).result,'started')
  }
  await ask('chat')
  assert.equal((await ask('send',first)).result,'blocked')
})
test('a transient outage while polling the relay recovers without a new pairing',{timeout:5000},async()=>{
  const controller=new AbortController()
  const origin=relayAddress('https://example.org')
  let opens=0,waits=0,stops=0
  const transport=async url=>{
    if(url.endsWith('/open'))opens++
    if(url.endsWith('/wait')){
      if(++waits===1)throw Error('offline')
      controller.abort()
    }
    if(url.endsWith('/close'))stops++
    return new Response(null,{status:204})
  }
  const stopped=once(controller.signal,'abort')
  await linkRelay({origin,key:randomBytes(32).toString('hex'),local:'http://127.0.0.1:65530',signal:controller.signal,
    persistent:true,transport,onLost:()=>assert.fail('lost')})
  await stopped
  assert.deepEqual([opens,waits,stops],[1,2,1])
})

test('stop button targets only the displayed turn and disappears after acceptance',async t=>{
  const f=fixture(t),calls=[]
  const c=createConversations({mode:'write',items:[{id:f.id}],pins:{intact:()=>true,locate:f.locate},
    desktop:{alive:()=>true,async interrupt(id,turn,valid,check){
      assert.equal(id,f.id);assert.equal(turn,f.turn);assert.ok(valid()&&await check())
      calls.push(turn);return {result:'stopping'}
    }}})
  const ask=(path,data={})=>c.handle(path,{number:1,...data},()=>true)
  const active=await ask('chat')
  assert.ok(active.turnKey&&!active.turnKey.includes(f.turn))
  const stop={op:'interrupt',ticket:active.ticket,turnKey:active.turnKey,id:randomUUID()}
  assert.equal((await ask('send',{...stop,turnKey:'stale'})).result,'blocked')
  assert.equal((await ask('send',stop)).result,'stopping')
  assert.equal((await ask('send',stop)).result,'blocked')
  const pending=await ask('chat')
  assert.equal(pending.turnKey,undefined);assert.equal(pending.stopping,true)
  f.add('turn_aborted')
  const done=await ask('chat')
  assert.equal(done.event,'aborted');assert.equal(done.stopping,false);assert.equal(done.turnKey,undefined)
  assert.deepEqual(calls,[f.turn])
})
test('stop fails closed for a different turn, stale ticket, paused host, side chat or read-only connection',async t=>{
  const f=fixture(t)
  let live=true
  const opts={mode:'write',items:[{id:f.id}],pins:{intact:()=>true,locate:f.locate},
    desktop:{alive:()=>live,interrupt(){assert.fail('no stop')}}}
  for(const config of [{mode:'read'},{items:[{id:f.id,side:true}]},{desktop:{alive:()=>true}}]){
    const c=createConversations({...opts,...config})
    assert.equal((await c.handle('chat',{number:1},()=>true)).turnKey,undefined)
  }
  const c=createConversations(opts)
  const {ticket,turnKey}=await c.handle('chat',{number:1},()=>true)
  const stop={number:1,op:'interrupt',ticket,turnKey,id:randomUUID()}
  assert.equal((await c.handle('send',{...stop,ticket:'old'},()=>true)).result,'blocked')
  live=false
  assert.equal((await c.handle('send',stop,()=>true)).result,'blocked')
  live=true
  f.add('task_complete');f.add('task_started',{turn_id:randomUUID()})
  assert.equal((await c.handle('send',stop,()=>true)).result,'blocked')
  const fresh=await c.handle('chat',{number:1},()=>true)
  assert.ok(fresh.turnKey&&fresh.turnKey!==turnKey)
})
test('interrupt RPC checks live status and never replays after losing response',async()=>{
  const {interruptTurn}=await import('../desktop-connect/controls.mjs')
  let status='idle',lost=false
  const id=randomUUID(),turn=randomUUID(),calls=[]
  const connect=()=>({init(){},stop(){},call(method,args){
    if(method==='thread/read')return {thread:{id,status:{type:status}}}
    assert.equal(method,'turn/interrupt');assert.deepEqual(args,{threadId:id,turnId:turn})
    calls.push(method)
    if(lost)throw Error('lost')
    return {}
  }})
  const go=check=>interruptTurn(connect,id,turn,()=>true,()=>check)
  assert.equal((await go(true)).result,'not-running')
  status='active'
  assert.equal((await go(false)).result,'blocked')
  assert.equal((await go(true)).result,'stopping')
  lost=true
  assert.equal((await go(true)).result,'unconfirmed')
  assert.equal(calls.length,2)
})

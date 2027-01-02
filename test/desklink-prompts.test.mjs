import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,appendFileSync,statSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {createConversations} from '../desktop-connect/conversations.mjs'
import {phoneRelay,relayAddress} from '../desktop-connect/relay.mjs'
import {menuGate} from '../desktop-connect/desktop-menu.mjs'
import ingress from '../cloudflare/pages/public/_worker.js'

const items=[{title:'Choose a task',options:['One','Two']},{title:'Choose a place',options:['Here','There']}]
function fixture(t,mode='write',questions=items){
  const root=mkdtempSync(join(tmpdir(),'desklink-prompt-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const file=join(root,'turn.jsonl'),id=randomUUID(),turn_id=randomUUID()
  const write=(type,payload)=>appendFileSync(file,JSON.stringify({type,timestamp:new Date().toISOString(),payload})+'\n')
  const call=(call_id='call_abcd',qs=questions)=>write('response_item',{type:'function_call',name:'request_user_input_async',call_id,arguments:JSON.stringify({questions:qs})})
  const reply=(call_id='call_abcd')=>write('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'<send_user_message_question_reply>\n'+JSON.stringify([{questionItemId:JSON.stringify(['request_user_input_async',call_id,0]),answer:'One'}])+'\n</send_user_message_question_reply>'}]})
  const event=type=>write('event_msg',{type,thread_id:id,turn_id})
  write('session_meta',{id});event('task_started');call()
  let active=true,count=0
  const desktop={alive:()=>true,answer:async(thread,choices,valid,check)=>{
    assert.equal(thread,id);assert.ok(valid()&&await check())
    assert.deepEqual(choices.map(c=>c.selected),[1,0]);count++
    return {result:'submitted'}
  }}
  const c=createConversations({items:[{id,workspace:root}],pins:{intact:()=>true,locate:()=>({file,info:statSync(file)})},mode,desktop,queue:()=>assert.fail('not a chat message')})
  const detail=()=>c.handle('chat',{number:1},()=>active)
  const send=(d,choices=[1,0])=>c.handle('send',{number:1,ticket:d.ticket,op:'answer',question:d.question?.key,choices,id:randomUUID()},()=>active)
  return {detail,send,reply,call,event,desktop,count:()=>count,revoke:()=>active=false,status:()=>c.status(0)}
}
test('structured prompt is returned during running turn with no raw call id; consumption is one-time',async t=>{
  const f=fixture(t)
  assert.equal((await f.status()).needsAnswer,true)
  const d=await f.detail()
  assert.ok(d.question.available)
  assert.deepEqual(d.question.items,items)
  assert.ok(!JSON.stringify(d).includes('call_abcd'))
  for(const choices of [[2,0],[-1,1],[1],['1',0],[0,1,0]])assert.equal((await f.send(d,choices)).result,'blocked')
  assert.equal((await f.send(d)).result,'submitted')
  assert.equal((await f.send(d)).result,'blocked')
  const after=await f.detail()
  assert.equal(after.question.locked,true)
  assert.equal((await f.send(after)).result,'blocked')
  assert.equal(f.count(),1)
  f.reply('call_unrelated');assert.ok((await f.detail()).question)
  f.reply();assert.equal((await f.detail()).question,undefined)
})
test('old, revoked, secret, malformed and completed choices cannot be sent',async t=>{
  for(const qs of [[{...items[0],isSecret:true}],[{...items[0],options:null}],[{...items[0],options:['A','A']}]]){
    assert.equal((await fixture(t,'write',qs).detail()).question,undefined)
  }
  assert.equal((await fixture(t,'read').detail()).question,undefined)
  const f=fixture(t),d=await f.detail()
  f.call('call_next')
  assert.equal((await f.send(d)).result,'blocked')
  f.event('task_complete')
  assert.equal((await f.detail()).question,undefined)
  assert.equal(f.count(),0)
  const g=fixture(t),q=await g.detail()
  g.revoke()
  await assert.rejects(g.send(q))
})
test('desktop answer revalidates after asynchronous navigation and after a local answer',async t=>{
  const f=fixture(t),d=await f.detail()
  f.desktop.answer=async(id,choices,valid,check)=>{
    const gate=menuGate({op:'answer',allowed:valid,sameTarget:()=>true,checkIdle:check})
    assert.equal(await gate.permit('OPEN'),true)
    f.reply()
    assert.equal(await gate.permit('READY'),false)
    return {result:'blocked'}
  }
  assert.equal((await f.send(d)).result,'blocked')
})
test('Pages mobile routes reject admin calls and preserve encrypted bytes',async()=>{
  const relay=relayAddress('https://desklink-relay.tai-yang.workers.dev')
  const url=phoneRelay(relay,true)
  assert.equal(new URL(url).pathname,new URL(relay).pathname)
  assert.equal(phoneRelay(relay),relay)
  assert.throws(()=>phoneRelay('https://example.com'+new URL(relay).pathname,true))
  for(const op of ['open','wait','reply','close','send?debug=1','unknown']){
    assert.equal((await ingress.fetch(new Request(url+'/'+op,{method:'POST'}),{})).status,404)
  }
  const send=(headers={})=>new Request(url+'/send',{method:'POST',headers,body:'encrypted'})
  assert.equal((await ingress.fetch(send({authorization:'test'}),{})).status,404)
  const env={RELAY:{async fetch(req){
    assert.equal(req.headers.get('cookie'),null)
    assert.equal(req.headers.get('x-desklink-client'),'android-v3')
    assert.equal(await req.text(),'encrypted')
    return new Response(null,{status:204})
  }}}
  assert.equal((await ingress.fetch(send({'x-desklink-client':'android-v3',cookie:'unrelated'}),env)).status,204)
})

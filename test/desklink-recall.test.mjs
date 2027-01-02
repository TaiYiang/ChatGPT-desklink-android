import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,appendFileSync,statSync,rmSync} from 'node:fs'
import {randomUUID,createHash} from 'node:crypto'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createConversations} from '../desktop-connect/conversations.mjs'
import {recallQueued} from '../desktop-connect/recall.mjs'
import {queueImage} from '../desktop-connect/uploads.mjs'

function setup(t,response='recalled',mode='write'){
 const dir=mkdtempSync(join(tmpdir(),'desklink-recall-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const id=randomUUID(),turn=randomUUID(),file=join(dir,'rollout-'+id+'.jsonl')
 writeFileSync(file,JSON.stringify({type:'session_meta',payload:{id}})+'\n')
 const append=(type,item)=>appendFileSync(file,JSON.stringify({timestamp:new Date().toISOString(),type:'event_msg',
   payload:{type,thread_id:id,turn_id:turn,item}})+'\n')
 append('task_started')
 const pins={intact:()=>true,locate:()=>({file,info:statSync(file)})}
 let time=1,allowed=true
 const queueId=randomUUID(),sent=[],calls=[]
 const desktop={alive:()=>true,async recall(thread,q,valid){
   assert.equal(valid(),true);calls.push([thread,q]);return response
 }}
 const c=createConversations({items:[{id},{id}],pins,mode,desktop,now:()=>time,
   queue:async req=>{sent.push(req);return {state:'queued',queuedMessageId:queueId}},
   saveFile:async(_,f)=>({text:'手机附件 · '+f.name,image:f.image?'sample.png':null})})
 const call=(path,args={})=>c.handle(path,{number:1,...args},()=>allowed)
 async function send(attachment){
   const {ticket}=await call('chat')
   const body={id:randomUUID(),text:'同样的内容',ticket}
   if(attachment){
     const bytes=Buffer.from(attachment==='png'?'89504e470d0a1a0a':'6869','hex')
     const upload=await call('send',{ticket,op:'upload',id:body.id,size:bytes.length,offset:0,part:bytes.toString('base64url'),name:'test.'+attachment})
     assert.equal(upload.result,'uploaded')
     body.attachment=createHash('sha256').update(bytes).digest('hex')
   }
   const reply=await call('send',body)
   assert.equal(reply.receipt,'queued')
   assert.equal(reply.deliveryId,body.id)
   assert.ok(reply.recallKey&&!JSON.stringify(reply).includes(queueId))
   const recall={id:body.id,op:'recall',recallKey:reply.recallKey}
   return {body,recall}
 }
 return {id,queueId,sent,calls,send,call,expire(){time+=46000},revoke(){allowed=false},
    observe(){append('item_completed',{type:'UserMessage',content:[{type:'Text',text:'同样的内容'}]})}}
}
for(const kind of [null,'png','txt'])test('withdraw exact pending '+(kind||'text')+' once, reopen and resend safely',async t=>{
 const f=setup(t)
 const {recall,body}=await f.send(kind)
 const detail=await f.call('chat')
 assert.equal(detail.enabled,false)
 assert.equal(detail.recallKey,recall.recallKey)
 const fake=randomUUID()
 assert.equal((await f.call('send',{...recall,id:fake})).result,'blocked')
 assert.equal((await f.call('send',{...recall,recallKey:fake})).result,'blocked')
 assert.equal((await f.call('send',{...recall,number:2})).result,'blocked')
 const results=await Promise.all([f.call('send',{...recall,queuedSubmissionId:fake}),f.call('send',recall)])
 assert.deepEqual(results.map(x=>x.result),['recalled','blocked'])
 assert.deepEqual(f.calls,[[f.id,f.queueId]])
 assert.equal((await f.call('send',body)).receipt,'recalled')
 const after=await f.call('chat')
 assert.ok(after.enabled&&after.ticket&&!after.recallKey)
 assert.equal(after.delivery,'recalled')
 await f.send()
 assert.equal((await f.call('send',recall)).result,'blocked')
 assert.equal(f.sent.length,2)
})
test('receipt disappears at observation, no interrupt or delete after processing',async t=>{
 const f=setup(t)
 const {recall}=await f.send()
 f.observe()
 assert.equal((await f.call('send',recall)).result,'blocked')
 assert.equal((await f.call('chat')).delivery,'observed')
 assert.equal(f.calls.length,0)
})
test('expired, read-only and revoked sessions cannot withdraw',async t=>{
 const f=setup(t)
 const {recall}=await f.send()
 f.expire()
 assert.equal((await f.call('send',recall)).result,'blocked')
 const fresh=(await f.call('chat')).recallKey
 assert.ok(fresh&&fresh!==recall.recallKey)
 assert.equal((await setup(t,'recalled','read').call('send',recall)).result,'blocked')
 f.revoke()
 await assert.rejects(f.call('send',{...recall,recallKey:fresh}),/denied/)
 assert.equal(f.calls.length,0)
})
for(const status of ['gone','unconfirmed','unavailable'])test('no false success on '+status,async t=>{
 const f=setup(t,status)
 const {recall}=await f.send()
 assert.equal((await f.call('send',recall)).result,status)
 assert.equal((await f.call('send',recall)).result,'blocked')
 const after=await f.call('chat')
 assert.equal(after.delivery,status==='unavailable'?'queued':'unconfirmed')
 assert.equal(!!after.recallKey,status==='unavailable')
 assert.equal(f.calls.length,1)
})
test('native queue delete uses receipt id and strict acknowledgement, no retry on transport failure',async()=>{
 const thread=randomUUID(),queued=randomUUID()
 for(const [deleted,out] of [[true,'recalled'],[false,'gone'],[1,'unconfirmed'],['lost','unconfirmed']]){
   let stopped=0,calls=0
   const transport=()=>({init(){},stop(){stopped++},call(method,params){
     calls++
     assert.equal(method,'thread/queue/delete')
     assert.deepEqual(params,{threadId:thread,queuedSubmissionId:queued})
     if(deleted==='lost')throw Error('timeout')
     return {deleted}
   }})
   assert.equal(await recallQueued(transport,thread,queued,()=>true),out)
   assert.equal(calls,1);assert.equal(stopped,1)
 }
 let allowed=true
 assert.equal(await recallQueued(()=>({init(){allowed=false},stop(){},call(){assert.fail()}}),thread,queued,()=>allowed),'blocked')
 const id=randomUUID()
 const sent=await queueImage(()=>({init(){},stop(){},call(){return {queuedSubmission:{id:queued,clientUserMessageId:id}}}}),
   {threadId:thread,id,image:'sample.png',text:'sample',beforeSubmit:()=>true})
 assert.equal(sent.queuedMessageId,queued)
})

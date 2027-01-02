import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {library,page,appendMessage} from '../desktop-connect/content.mjs'
import {control} from '../desktop-connect/controls.mjs'
import {createConversations} from '../desktop-connect/conversations.mjs'

test('mobile history reassembles 100 long messages and retains all attachments within frame size',()=>{
 const list=[]
 for(let j=0;j<100;j++)appendMessage(list,{role:'user',at:j,text:'x'.repeat(5999)+'😃'+'\n'.repeat(15000)})
 const refs=Array.from({length:80},(_,i)=>({name:'a',url:'https://example.org/'+i+'x'.repeat(2048)}))
 appendMessage(list,{role:'assistant',at:0,text:'',links:refs})
 let all=[],n=list.length
 while(n){
   const part=page(list,n)
   assert.ok(part.before<n&&Buffer.byteLength(JSON.stringify(part))<60000)
   all=[...part.messages,...all];n=part.before
 }
 assert.deepEqual(all,list)
 assert.equal(all.flatMap(m=>m.links||[]).length,80)
 assert.equal(all.map(x=>x.text).join(''),('x'.repeat(5999)+'😃'+'\n'.repeat(15000)).repeat(100))
 assert.ok(page(list,list.length+1).unavailable)
})
test('content is pinned to this chat and cannot be requested by path or after replacement',async t=>{
 const root=mkdtempSync(join(tmpdir(),'dl-attachments-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const file=join(root,'a.png')
 writeFileSync(file,Buffer.alloc(52000,3))
 const lib=library(root,randomUUID()),other=library(root,randomUUID())
 const msg=lib.project({type:'UserMessage',content:[{type:'local_image',path:file},{type:'text',text:'[link](https://example.org) [blocked](../secret.md) [hidden](.config.txt)'}]},123)
 assert.equal(msg.links.length,2)
 assert.equal(msg.links[1].kind,'web')
 assert.ok(!JSON.stringify(msg).includes(root))
 const key=msg.links[0].key
 assert.ok((await other.chunk(key,0)).unavailable)
 assert.ok((await lib.chunk(file,0)).unavailable)
 assert.equal(Buffer.from((await lib.chunk(key,0)).data,'base64').length,45000)
 assert.equal(Buffer.from((await lib.chunk(key,45000)).data,'base64').length,7000)
 writeFileSync(file,'new')
 assert.ok((await lib.chunk(key,0)).unavailable)
 assert.equal(lib.project({type:'Reasoning',content:[{type:'Text',text:'no'}]}),null)
})
test('desktop operations require live idle target, allowed model, authorization and verified response',async()=>{
 const id=randomUUID(),sent=[]
 let active=false,model='one',allowed=true
 const connect=()=>({init(){},stop(){},async call(method,p){
   if(method==='model/list')return {data:[{model:'two',displayName:'two'},{model:'hidden',hidden:true}]}
   assert.equal(p.threadId,id)
   if(method==='thread/read')return {thread:{id,model,status:{type:active?'active':'idle'}}}
   sent.push(method)
   if(method==='thread/settings/update')model=p.model
   return {}
 }})
 const run=(op,m)=>control(connect,id,op,m,()=>allowed)
 assert.equal((await run('options')).models.length,1)
 assert.equal((await run('model','hidden')).result,'blocked')
 assert.equal((await run('model','two')).result,'changed')
 assert.equal((await run('compact')).result,'started')
 active=true;assert.equal((await run('compact')).result,'not-idle')
 allowed=false;assert.equal((await run('compact')).result,'blocked')
 assert.deepEqual(sent,['thread/settings/update','thread/compact/start'])
})
test('control commands require write permission and one-time ticket and do not enqueue chat text',async()=>{
 for(const mode of ['read','write']){
 const c=createConversations({mode,demo:true,items:[{id:randomUUID(),event:'completed'}],pins:{intact:()=>true},queue:()=>assert.fail()})
 const detail=await c.handle('chat',{number:1},()=>true)
 const request={number:1,id:randomUUID(),op:'compact',ticket:detail.ticket}
 const run=()=>c.handle('send',request,()=>true)
 assert.equal((await run()).result,mode==='write'?'started':'blocked')
 assert.equal((await run()).result,'blocked')
 }
})

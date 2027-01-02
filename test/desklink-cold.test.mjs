import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {routeControl} from '../desktop-connect/desktop-runtime.mjs'
import {menuGate} from '../desktop-connect/desktop-menu.mjs'

const id=randomUUID()
function fixture(status,returned=id){
  const log=[]
  const connect=()=>({init(){},stop(){},async call(method,p){
    log.push(method)
    if(method==='model/list')return {data:[{model:'new'}]}
    assert.equal(p.threadId,id)
    if(method==='thread/read')return {thread:{id:returned,status:{type:status},model:'old'}}
    if(method==='thread/settings/update')throw Error('lost response')
    assert.fail(method)
  }})
  const menu=async()=>{log.push('menu');return {result:'ready'}}
  return {log,connect,menu,id,action:'options',valid:()=>true}
}
test('cold model picker reaches desktop navigation only with a valid target',async()=>{
  const f=fixture('notLoaded')
  assert.equal((await routeControl(f)).result,'ready')
  assert.deepEqual(f.log,['thread/read','menu'])
  for(const status of ['active','systemError','unknown']){
    const g=fixture(status)
    assert.equal((await routeControl(g)).result,'not-idle')
    assert.deepEqual(g.log,['thread/read'])
  }
  const other=fixture('notLoaded',randomUUID())
  assert.equal((await routeControl(other)).result,'blocked')
  assert.deepEqual(other.log,['thread/read'])
  assert.equal((await routeControl({...f,action:'compact'})).result,'not-idle')
  assert.equal((await routeControl({...f,checkIdle:async()=>false})).result,'blocked')
  assert.equal(f.log.filter(x=>x==='menu').length,1)
})
test('a submitted model change is never retried via the menu',async()=>{
  const f=fixture('idle')
  assert.equal((await routeControl({...f,action:'model',model:'new'})).result,'unconfirmed')
  assert.deepEqual(f.log,['thread/read','model/list','thread/read','thread/settings/update'])
})
test('navigation and mutation are gated separately against activity, revocation and title changes',async()=>{
  for(const invalidate of ['allowed','sameTarget','idle','none']){
    const state={allowed:true,sameTarget:true,idle:true}
    const gate=menuGate({op:'model',allowed:()=>state.allowed,sameTarget:()=>state.sameTarget,checkIdle:async()=>state.idle})
    assert.equal(await gate.permit('OPEN'),true)
    assert.equal(await gate.permit('OPEN'),false)
    state[invalidate]=false
    assert.equal(await gate.permit('READY'),invalidate==='none')
    assert.equal(gate.submitted,invalidate==='none')
    assert.equal(await gate.permit('READY'),false)
  }
  let allowed=true
  const gate=menuGate({op:'options',allowed:()=>allowed,sameTarget:()=>true,checkIdle:async()=>{allowed=false;return true}})
  assert.equal(await gate.permit('OPEN'),false)
  assert.equal(gate.submitted,false)
})

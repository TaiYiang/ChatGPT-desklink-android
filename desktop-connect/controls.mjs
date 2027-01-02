import {spawn} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {createInterface} from 'node:readline'
import {validId} from '../src/desktop.mjs'

const version=readFileSync(new URL('./release-tag.txt',import.meta.url),'utf8').trim().slice(1)

// Use only a server which has the pinned conversation loaded. Never resume,
// reconfigure global settings, or open a second copy of a live conversation.
export function proxy(executable,signal){
  const child=spawn(executable,['app-server','proxy'],{windowsHide:true,stdio:['pipe','pipe','ignore'],signal})
  const pending=new Map()
  let serial=0
  const stop=()=>{
    for(const fn of pending.values())fn(null)
    pending.clear()
    if(!child.killed)child.kill()
  }
  child.stdin.on('error',stop);child.on('error',stop);child.on('exit',stop)
  createInterface({input:child.stdout}).on('line',line=>{
    let msg
    try{msg=JSON.parse(line)}catch{return}
    if(!msg.method)pending.get(msg.id)?.(msg.result)
  })
  const call=(method,params)=>new Promise((resolve,reject)=>{
    const id=++serial
    const timer=setTimeout(()=>{pending.delete(id);reject(Error('timeout'))},2000)
    pending.set(id,result=>{
      pending.delete(id);clearTimeout(timer)
      if(!result)reject(Error('unavailable'));else resolve(result)
    })
    child.stdin.write(JSON.stringify({method,params,id})+'\n')
  })
  return {stop,call,async init(){
    await call('initialize',{clientInfo:{name:'desklink',title:'ChatGPT多端互联',version},capabilities:{experimentalApi:true}})
    child.stdin.write('{"method":"initialized"}\n')
  }}
}
export async function control(connect,id,action,model,allowed,checkIdle=allowed){
  if(!validId(id)||!['options','compact','model'].includes(action)||!allowed())return {result:'blocked'}
  let rpc,submitted=false
  try{
    rpc=connect()
    await rpc.init()
    const read=async()=> (await rpc.call('thread/read',{threadId:id,includeTurns:false})).thread
    const target=await read()
    if(!allowed()||target?.id!==id)return {result:'blocked'}
    if(target.status?.type==='notLoaded'&&action!=='compact')return {result:'needs-open'}
    if(target.status?.type!=='idle')return {result:'not-idle'}
    const models=[]
    if(action!=='compact'){
      let cursor=null
      do{
        const list=await rpc.call('model/list',{cursor,limit:100,includeHidden:false})
        for(const item of list.data){
          if(!item.hidden&&typeof item.model==='string'&&/^[\w./:+-]{1,120}$/.test(item.model))
            models.push({id:item.model,name:String(item.displayName||item.model).slice(0,100)})
        }
        cursor=list.nextCursor
      }while(cursor&&models.length<100)
    }
    if(!allowed())return {result:'blocked'}
    if(action==='options')return {result:'ready',models:models.slice(0,100),model:target.model}
    if(action==='model'&&!models.some(m=>m.id===model))return {result:'blocked'}
    if(!await checkIdle())return {result:'blocked'}
    const fresh=await read()
    if(fresh.id!==id||fresh.status?.type!=='idle'||!allowed())return {result:'blocked'}
    submitted=true
    if(action==='compact'){
      await rpc.call('thread/compact/start',{threadId:id})
      return {result:'started'}
    }
    await rpc.call('thread/settings/update',{threadId:id,model})
    const check=await read()
    return check.id===id&&check.model===model?{result:'changed',model}:{result:'unconfirmed'}
  }catch{return {result:submitted?'unconfirmed':'unavailable'}}
  finally{rpc?.stop()}
}

// Interrupt only the turn represented by the button the phone displayed.
// Never navigate, resume, select a different target or replay a lost reply.
export async function interruptTurn(connect,threadId,turnId,allowed,checkTurn){
  let rpc,submitted=false
  try{
    if(!allowed()||!threadId||!turnId)return {result:'blocked'}
    rpc=connect()
    await rpc.init()
    const {thread}=await rpc.call('thread/read',{threadId,includeTurns:false})
    if(thread?.id!==threadId||thread.status?.type!=='active')return {result:'not-running'}
    if(!allowed()||!await checkTurn()||!allowed())return {result:'blocked'}
    submitted=true
    await rpc.call('turn/interrupt',{threadId,turnId})
    return {result:'stopping'}
  }catch{return {result:submitted?'unconfirmed':'unavailable'}}
  finally{rpc?.stop()}
}

import { createInterface } from 'node:readline'
import { createCatalog } from './catalog.mjs'
import { createConversations } from './conversations.mjs'
import { createReader, activity } from './activity.mjs'
import { linkRelay, relayAddress, phoneRelay } from './relay.mjs'
import QRCode from 'qrcode'
import { createChannel, projectLabels, isLanAddress } from './channel.mjs'

import {createLocalIndex} from '../src/local-index.mjs'
if(process.argv.length!==2)process.exit(2)
const index = createLocalIndex({sidebar:true})
const send = message => {if (!process.stdout.destroyed) process.stdout.write(JSON.stringify(message)+'\n')}
let rows=[], run, ended=false
const localCache=new Map()
function list(){
  if(run)return
  const snapshot=index.list()
  rows=snapshot.threads.filter(t=>t.projectId && ['explicit','workspace-hint'].includes(t.projectAssociation))
  send({phase:'list',available:snapshot.available,
    rows:rows.map((t,i)=>({i,project:t.projectName,group:t.projectId,title:t.title,hint:t.projectAssociation==='workspace-hint'}))})
}
function stop(reason='stopped', expected=run){
  if(!expected||run!==expected)return
  run=null
  expected.cancel.abort()
  expected.channel?.close()
  expected.desktop?.close()
  if(!ended)send({phase:'closed',reason})
}
function select(selected){
  if(!Array.isArray(selected)||selected.length<1||selected.length>20||
    new Set(selected).size!==selected.length||!selected.every(i=>Number.isInteger(i)&&rows[i]))throw Error('selection')
  const items=selected.map(i=>rows[i])
  const pins=index.pinSelection(items.map(t=>({threadId:t.id,projectId:t.projectId})))
  if(!pins?.intact())throw Error('changed')
  return {items,pins}
}
let overview
function refreshAll(){
  try{
    if(!overview)overview=createCatalog({index})
    const entries=overview.rows()
    send({phase:'overview',available:true,rows:entries.map(({group,...t})=>({...t,group:String(group)}))})
  }catch{send({phase:'overview',available:false,rows:[]})}
}
let inspection=0
function cancelInspection(){
  inspection++
  localCache.clear()
}
async function inspect({selected, request}){
  const turn=++inspection
  try{
    const {pins}=select(selected)
    const cache=new Map(),events=[]
    for(let i=0;i<selected.length;i++){
      if(turn!==inspection||ended||run)return
      if(!pins.intact())throw Error('changed')
      const id=rows[selected[i]].id
      if(localCache.has(id))cache.set(id,localCache.get(id))
      if(!cache.has(id))cache.set(id,createReader(id))
      events.push(activity(await cache.get(id)(pins.locate(i))))
    }
    if(turn===inspection&&!ended&&!run&&pins.intact()){
      localCache.clear()
      for(const [id,value] of cache)localCache.set(id,value)
      return send({phase:'records',events,request})
    }
  }catch{}
  if(turn===inspection&&!ended&&!run){
    localCache.clear()
    send({phase:'records',events:[],request})
  }
}
async function start({all=false,allowInterrupt=false,selected, hours, persistent=false, names, provider, address, mode='status', relayURL, relayKey, pages=false}){
  if(run||ended)return
  cancelInspection()
  const session={cancel:new AbortController()}
  run=session
  try{
    if(typeof names!=='boolean'||typeof persistent!=='boolean')throw Error('selection')
    if(persistent){
      if(all!==true||selected!==undefined||mode!=='write'||hours!==undefined)throw Error('selection')
    }else if(![1,4,8,24].includes(hours))throw Error('selection')
    if(!['lan','relay'].includes(provider))throw Error('connector')
    const lan=provider==='lan'
    if(lan&&!isLanAddress(address))throw Error('lan')
    const automatic=all===true && selected===undefined
    const {items,pins}=automatic?{items:[],pins:{intact:()=>!session.cancel.signal.aborted}}:select(selected)
    const labels=projectLabels(items,names)
    const relay=provider==='relay'?relayAddress(relayURL):null
    const mobile=phoneRelay(relay,pages===true&&!!relay)
    if(mode==='write'){
      try{
        const {desktopRuntime}=await import('./desktop-runtime.mjs')
        if(run!==session)return
        session.desktop=await desktopRuntime(session.cancel.signal)
        if(!persistent||allowInterrupt!==true)delete session.desktop.interrupt
        if(run!==session){session.desktop.close();return}
      }catch{throw Error('desktop')}
    }
    const options={items,pins,names,mode,desktop:session.desktop,queue:session.desktop?.queue,signal:session.cancel.signal}
    const catalog=automatic?createCatalog({...options,index}):null
    const conversations=catalog||createConversations(options)
    const notify=msg=>{
      if(run!==session)return
      if(msg.phase==='closed')stop(msg.reason,session)
      else if(msg.phase==='closing'){
        session.desktop?.close()
        session.desktop=null
        send(msg)
      }else send(msg)
    }
    send({phase:'opening'})
    const channel=await createChannel({pins,labels,hours,persistent,notify,conversations,relay:mobile,catalog,lan:lan?address:null})
    if(run!==session){channel.close();return}
    session.channel=channel
    if(relay)await linkRelay({origin:relay,pages:pages===true,key:relayKey,local:channel.local,signal:session.cancel.signal,onDelivered:channel.delivered,persistent,onLost:reason=>stop(reason,session)})
    if(run!==session)return
    const invite=channel.invite(mobile || channel.local)
    const qr=await QRCode.toDataURL(invite.url,{width:480,margin:4,errorCorrectionLevel:'M'})
    if(run===session)send({phase:'invited',qr:qr.split(',')[1],deadline:invite.deadline,
      check:lan?channel.local+'/healthz':undefined})
  }catch(error){
    const reason=['relay','relay-key','desktop','lan','selection','changed','connector','network','timeout'].includes(error.message)?error.message:'unavailable'
    stop(reason,session)
  }
}
const pipe=createInterface({input:process.stdin})
function shutdown(){
  ended=true
  stop()
  pipe.close()
  process.stdin.destroy()
}
process.stdout.on('error',shutdown)
pipe.once('close',shutdown)
process.once('SIGTERM',shutdown)
pipe.on('line',text=>{
  try{
    const message=JSON.parse(text)
    switch(message.action){
      case 'overview': refreshAll();break
      case 'start': void start(message);break
      case 'inspect': if(!run) void inspect(message);break
      case 'approve': run?.channel?.approve(message.match);break
      case 'stop': if(run?.channel)run.channel.revoke();else stop();break
      case 'pause': cancelInspection();break
      case 'refresh': if(!run){cancelInspection();list()}break
      case 'quit': shutdown();break
    }
  }catch{stop('unavailable')}
})
list()

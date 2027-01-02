import {validId} from '../src/desktop.mjs'
import {uploadStore,materialize} from './uploads.mjs'
import {checkedChoices} from './questions.mjs'
import {library,page} from './content.mjs'
import { randomBytes, createHash } from 'node:crypto'
import { queueDesktopMessage } from '../src/desktop-queue.mjs'
import { createReader, activity } from './activity.mjs'

const digest = text => createHash('sha256').update(text).digest('hex')
const token = () => randomBytes(18).toString('base64url')
export function createConversations({items, pins, demo=false, mode='status', names=true, desktop,
  queue=queueDesktopMessage, now=Date.now, signal, uploads, saveFile=materialize}) {
  if(!['status','read','write'].includes(mode))throw Error('selection')
  const read=mode!=='status', write=mode==='write'
  // Old receipts can be evicted safely. Each operation also consumes a
  // one-time ticket, so a late retry with the original ticket cannot run.
  function trim(records){
    if(records.size>500)records.delete(records.keys().next().value)
  }
  uploads??=write?uploadStore(now,signal):null
  const receipts=new Map()
  const slots=items.map(t=>({
    files:null,actions:new Set(),read:createReader(t.id,false,t.side), opened:false, chain:Promise.resolve(), ticket:null, pending:null,
    simulated:demo?{event:t.event, at:now(), messages:[
      {role:'user',text:'演示一下手机和电脑的消息同步。',at:now()},
      {role:'assistant',text:'这是虚构会话。发一条消息试试，示例不会调用模型。',at:now()}
    ]}:null
  }))
  function serial(i,fn) {
    const slot=slots[i]
    const result=slot.chain.then(()=>fn(slot))
    slot.chain=result.catch(()=>{})
    return result
  }
  async function current(i,slot,opening=false){
    if(signal?.aborted||!pins.intact())throw Error('changed')
    if(demo)return slot.simulated
    // A directory refresh only needs turn events. Load conversation text
    // lazily for the individual thread the phone actually opens.
    if(opening&&read&&!slot.opened){
      slot.opened=true
      slot.files=library(items[i].workspace,items[i].id)
      slot.read=createReader(items[i].id,true,items[i].side,slot.files)
    }
    return slot.read(pins.locate(i),user=>{
      const p=slot.pending
      if(p && user.offset>=p.offset && digest(user.text)===p.hash){
        slot.pending=null
        slot.receipt='observed'
      }
    })
  }
  function canSend(slot,r){
    return write && (demo||desktop?.alive()) && !slot.pending && !r.partial && r.event!=='unknown'
  }
  // The queue ID never crosses the wire. A separate short-lived grant permits
  // exactly one recall attempt even while a pending message blocks new sends.
  function recallGrant(slot){
    const p=slot.pending
    if(!write||!p?.queueId||p.state!=='queued'||!desktop?.recall||!desktop.alive())return {}
    if(!p.grant||p.grant.until<now()+10000)p.grant={key:token(),until:now()+45000}
    return {recallKey:p.grant.key,deliveryId:slot.deliveryId}
  }
  function summary(slot,r){
    return {event:activity(r,now()), ...(write&&r.question?{needsAnswer:true}:{}), ...(r.unavailable?{unavailable:true}:{}), at:r.at, delivery:slot.pending?.state||slot.receipt||''}
  }
  return {
    mode,
    names:()=>names?pins.names?.():null,
    status(i){return serial(i,async slot=>summary(slot,await current(i,slot)))},
    async handle(path,data,authorized) {
      const {number,text,id,ticket}=data||{}
      const i=number-1
      if(!read || !Number.isInteger(number) || !slots[i] || !authorized())throw Error('denied')
      return serial(i,async slot=>{
        const r=await current(i,slot,true)
        if(!authorized())throw Error('closed')
        if(path==='chat'&&data.op){
          if(r.unavailable)return {number,unavailable:true}
          if(data.op==='asset'){
            if(!slot.files||!r.messages.some(m=>m.links?.some(a=>a.key===data.key)))return {number,unavailable:true}
            return {number,...await slot.files.chunk(data.key,data.offset)}
          }
          if(data.op==='history')return {number,...page(r.messages,data.before)}
          return {number,unavailable:true}
        }
        if(path==='chat'){
          const enabled=!!canSend(slot,r)
          if(!slot.ticket || slot.ticket.expiry<now()+10000){
            slot.ticket={key:token(),expiry:now()+45000}
          }
          const stoppable=enabled&&r.event==='started'&&r.turn&&desktop?.interrupt&&!r.question&&!items[i].side
          if(!stoppable||slot.interrupt?.turn!==r.turn)slot.interrupt=null
          if(stoppable&&slot.stopping!==r.turn&&!slot.interrupt)
            slot.interrupt={turn:r.turn,value:token()}
          const window=page(r.messages)
          const revision=digest(JSON.stringify(window))
          return {number,...summary(slot,r),revision,messages:data.revision===revision?undefined:window.messages,enabled,
            before:window.before,total:window.total,model:r.model,controls:write,rich:true,uploads:write,
            deliveryId:write?slot.deliveryId:undefined,...recallGrant(slot),turnKey:slot.interrupt?.value,
            stopping:!!(stoppable&&slot.stopping===r.turn),
            ...(write&&r.question?{question:{key:r.question.key,items:r.question.items,
              locked:slot.answered===r.question.key,available:!!desktop?.answer&&!items[i].side}}:{}),
            ticket:enabled?slot.ticket.key:undefined}
        }
        if(path==='send'&&data.op!==undefined){
          const op=data.op
          const expires=slot.ticket?.expiry||0
          if(op==='recall'){
            const p=slot.pending,grant=p?.grant
            const valid=()=>write&&authorized()&&!signal?.aborted&&pins.intact()&&desktop?.alive()&&
              slot.pending===p&&slot.deliveryId===id&&p?.state==='queued'&&now()<grant.until
            if(!grant||!validId(id)||!desktop?.recall||grant.key!==data.recallKey||!valid())
              return {number,result:'blocked'}
            p.grant=null
            let result='unconfirmed'
            try{result=await desktop.recall(items[i].id,p.queueId,valid)}catch{}
            if(result==='recalled'){
              p.state=slot.receipt='recalled'
              slot.pending=null
              slot.ticket=null
            }else if(result==='gone'||result==='unconfirmed'){
              // A consumed item can be in transit to the log. Don't resend it
              // or infer successful removal just because an ID disappeared.
              p.queueId=null
              p.state='unconfirmed'
            }else if(result!=='unavailable')result='blocked'
            return {number,result,deliveryId:id}
          }
          if(op==='interrupt'){
            const key=slot.interrupt
            const valid=()=>write&&authorized()&&pins.intact()&&!signal?.aborted&&now()<expires&&desktop?.alive()
            if(!key||!desktop?.interrupt||!valid()||!canSend(slot,r)||!slot.ticket||ticket!==slot.ticket.key||
               data.turnKey!==key.value||key.turn!==r.turn||r.event!=='started'||r.question||items[i].side||
               typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id)||slot.actions.has(id))return {number,result:'blocked'}
            slot.ticket=null;slot.interrupt=null
            slot.actions.add(id);trim(slot.actions)
            const sameTurn=async()=>{
              if(!valid())return false
              const fresh=await current(i,slot)
              return valid()&&canSend(slot,fresh)&&fresh.turn===key.turn&&fresh.event==='started'&&!fresh.question
            }
            if(!await sameTurn())return {number,result:'blocked'}
            let result='unconfirmed'
            try{result=(await desktop.interrupt(items[i].id,key.turn,valid,sameTurn))?.result||result}catch{}
            if(['stopping','unconfirmed'].includes(result))slot.stopping=key.turn
            return {number,result}
          }
          if(op==='upload'){
            if(!write||!canSend(slot,r)||!slot.ticket||ticket!==slot.ticket.key||now()>=expires||
               !pins.intact()||signal?.aborted||!authorized())return {number,result:'blocked'}
            const offset=uploads.put(slot,data)
            if(!offset)return {number,result:'blocked'}
            slot.ticket.expiry=now()+45000
            return {number,result:'uploaded',offset}
          }
          if(op==='answer'){
            const choices=checkedChoices(r.question,data)
            const valid=()=>now()<expires&&authorized()&&pins.intact()&&!signal?.aborted&&canSend(slot,r)
            const check=async()=>{
              if(!valid())return false
              const fresh=await current(i,slot)
              return valid()&&fresh.event==='started'&&!fresh.partial&&!fresh.unavailable&&
                fresh.turn===r.turn&&fresh.question?.key===data.question
            }
            if(!choices||!valid()||r.event!=='started'||items[i].side||!desktop?.answer||!slot.ticket||ticket!==slot.ticket.key||
               slot.answered===data.question||typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id)||slot.actions.has(id))return {number,result:'blocked'}
            slot.actions.add(id);trim(slot.actions);slot.ticket=null
            if(!await check())return {number,result:'blocked'}
            slot.answered=data.question
            try{
              const reply=await desktop.answer(items[i].id,choices,valid,check)
              if(['unavailable','blocked','loading'].includes(reply?.result))slot.answered=null
              return {number,result:reply?.result||'unconfirmed'}
            }catch{return {number,result:'unconfirmed'}}
          }
          const ok=()=>now()<expires&&authorized()&&pins.intact()&&!signal?.aborted&&canSend(slot,r)&&r.event!=='started'
          if(!['options','compact','model'].includes(op)||!ok()||!slot.ticket||ticket!==slot.ticket.key||slot.ticket.expiry<=now())
            return {number,result:'blocked'}
          if(op!=='options'){
            if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id)||slot.actions.has(id))return {number,result:'blocked'}
            slot.actions.add(id);trim(slot.actions)
            slot.ticket=null
          }
          if(demo){
            const models=[{id:'demo-a',name:'示例 A'},{id:'demo-b',name:'示例 B'}]
            if(op==='options')return {number,result:'ready',models,model:r.model||'demo-a'}
            if(op==='model'&&!models.some(m=>m.id===data.model))return {number,result:'blocked'}
            if(op==='model')r.model=data.model
            r.messages.push({role:'progress',text:op==='compact'?'示例 · 上下文已压缩':'示例 · 已切换模型',at:now()})
            return {number,result:op==='compact'?'started':'changed',model:r.model}
          }
          // Loading a cold thread can take seconds. Check the recorded turn
          // again at each navigation/commit gate, not just at ticket issue.
          const checkIdle=async()=>{
            if(!ok())return false
            const fresh=await current(i,slot)
            return ok()&&canSend(slot,fresh)&&!fresh.unavailable&&fresh.event!=='started'&&fresh.turn===r.turn
          }
          const result=await desktop?.control?.(items[i].id,op,data.model,ok,checkIdle)
          return {number,...(result||{result:'unavailable'})}
        }
        const attached=data.attachment!==undefined
        if(path!=='send'||!write||typeof text!=='string'||(!text.trim()&&!attached)||text.length>2000||
          (attached&&(typeof data.attachment!=='string'||!/^[0-9a-f]{64}$/.test(data.attachment)))||
          /[\0-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)||typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw Error('denied')
        const hash=digest(JSON.stringify([text.trim(),data.attachment]))
        const existing=receipts.get(id)
        if(existing){
          if(existing.request!==hash||existing.number!==number)throw Error('duplicate')
          return {number,receipt:existing.state}
        }
        if(!canSend(slot,r)||!slot.ticket||ticket!==slot.ticket.key||slot.ticket.expiry<=now())
          return {number,receipt:'not-submitted'}
        const expiry=slot.ticket.expiry
        slot.ticket=null
        const valid=()=>authorized()&&!signal?.aborted&&now()<expiry&&pins.intact()&&(demo||desktop.alive())
        let asset
        if(attached){
          const file=uploads.take(slot,id,data.attachment)
          if(!file||!valid())return {number,receipt:'not-submitted',error:'attachment'}
          try{asset=await saveFile(items[i].id,file,text.trim(),{demo})}
          catch{return {number,receipt:'not-submitted',error:'attachment'}}
          if(!valid()){await asset.discard();return {number,receipt:'not-submitted'}}
        }
        const body=asset?.text||text.trim()
        const entry={request:hash,hash:digest(body),number,state:'unconfirmed',offset:r.offset}
        receipts.set(id,entry);trim(receipts)
        slot.deliveryId=id
        slot.pending=entry
        if(demo){
          r.messages.push({role:'user',text:body,at:now()})
          r.event='started';r.at=now()
          setTimeout(()=>{
            if(signal?.aborted)return
            slot.pending=null;slot.receipt='observed'
            r.messages.push({role:'assistant',text:'示例已收到「'+body.slice(0,150)+'」。',at:now()})
            r.messages=r.messages.slice(-16)
            r.event='completed';r.at=now()
          },1200).unref()
          entry.state='queued'
        }else{
          try{
            const result=await queue({threadId:items[i].id,text:body,signal,timeoutMs:4500,
              ...(asset?.image?{image:asset.image,id}:{}),beforeSubmit:valid})
            if(['queued','not-submitted'].includes(result.state))entry.state=result.state
            if(entry.state==='queued'&&validId(result.queuedMessageId)&&validId(id))entry.queueId=result.queuedMessageId
          }catch{} // Never retry an uncertain submission.
          if(entry.state==='not-submitted'){await asset?.discard();slot.pending=null;slot.receipt='not-submitted'}
        }
        return {number,receipt:entry.state,...recallGrant(slot)}
      })
    }
  }
}

import {questionEvent} from './questions.mjs'
import {appendMessage,library} from './content.mjs'
import { open, stat } from 'node:fs/promises'
import { createZstdDecompress } from 'node:zlib'
import { validId } from '../src/desktop.mjs'

// Only project the desktop's user-visible text events. Never serialize a raw log item.
const decode = new TextDecoder('utf-8', { fatal: true })
const limit = 16 * 1024 * 1024
const sameFile = (a,b) => a.dev===b.dev && a.ino===b.ino && a.birthtimeMs===b.birthtimeMs
const unknown = () => ({ event:'unknown', messages:[], at:0, unavailable:true })

function apply(row, state, id, body, offset, onUser, side, files) {
  if(row.type==='session_meta') {
    if(offset!==0 || row.payload?.id!==id)throw Error('identity')
    state.header=true
    return
  }
  if(!state.header)throw Error('header')
  if(row.type!=='event_msg'){questionEvent(row,state,id);return}
  const p=row.payload
  if(!p || (p.thread_id!=null && p.thread_id!==id))throw Error('identity')
  const at=Date.parse(row.timestamp)||0
  if(p.type==='thread_settings_applied'&&p.thread_id===id&&typeof p.thread_settings?.model==='string')
    state.model=p.thread_settings.model.slice(0,120)
  if(p.type==='task_started') {
    if(!validId(p.turn_id))throw Error('turn')
    state.question=null
    state.turn=p.turn_id
    state.event='started'
    state.at=at
    return
  }
  if(!['task_complete','turn_aborted','item_completed'].includes(p.type))return
  // A cancelled side chat can have no start event. Report the cancellation
  // only for display. Keep the unverified turn ineligible for sending.
  if(side && p.type==='turn_aborted' && !state.turn && validId(p.turn_id) && at>0){
    state.sideCancelled=true
    state.at=at
    return
  }
  if(!state.turn || p.turn_id!==state.turn || state.event!=='started'){
    if(p.type==='item_completed')return
    throw Error('turn')
  }
  if(p.type!=='item_completed'){
    state.question=null
    state.event=p.type==='turn_aborted'?'aborted':p.error?'failed':'completed'
    state.at=at
    return
  }
  if(p.thread_id!==id)return
  state.at=at
  const item=p.item
  if(!body || !item)return
  const message=files?.project(item,at)
  if(!message)return
  if(message.role==='user'&&message.text)onUser?.({text:message.text,offset,turn:state.turn})
  appendMessage(state.messages,message)
}

async function* chunks(handle,info,offset,compressed){
  if(!compressed){
    for(let pos=offset;pos<info.size;){
      const buffer=Buffer.allocUnsafe(Math.min(info.size-pos,256*1024))
      const {bytesRead}=await handle.read(buffer,0,buffer.length,pos)
      if(!bytesRead)throw Error('truncated')
      pos+=bytesRead
      yield buffer.subarray(0,bytesRead)
    }
    return
  }
  const input=handle.createReadStream({autoClose:false,start:0,end:info.size-1})
  const decoder=createZstdDecompress({chunkSize:256*1024})
  let bytes=0
  input.on('error',err=>decoder.destroy(err))
  try{
    for await(const data of input.pipe(decoder)){
      if((bytes+=data.length)>256*1024*1024)throw Error('too large')
      yield data
    }
  }finally{input.destroy();decoder.destroy()}
}

export function createReader(id, body=false, side=false, files=body?library(null,id):null) {
  let last
  return async function read(located, onUser) {
    const {file,info,compressed=false}=located||{}
    if(!file||!info || !validId(id))return unknown()
    let handle
    try{
      if(last&&last.compressed!==compressed)last=null
      if(last&&(!sameFile(last.info,info)||last.file!==file||(!compressed&&info.size<last.offset)))throw Error('changed')
      if(last&&last.info.size===info.size&&last.info.mtimeMs===info.mtimeMs&&last.info.ctimeMs===info.ctimeMs)return last
      if(compressed)last=null
      handle=await open(file,'r')
      if(!sameFile(info,await handle.stat()))throw Error('changed')
      const state=last?{...last,messages:last.messages.slice()}:{...unknown(),offset:0}
      if(last){
        const checkpoint=Buffer.alloc(last.tail.length)
        await handle.read(checkpoint,0,checkpoint.length,last.offset-checkpoint.length)
        if(!checkpoint.equals(last.tail)||info.size===last.offset)throw Error('rewritten')
      }
      // Read each complete line once. A write split across refreshes is retried from its start.
      let pending=Buffer.alloc(0)
      const users=[]
      for await (const data of chunks(handle,info,state.offset,compressed)){
        const chunk=Buffer.concat([pending,data])
        let start=0,end
        while((end=chunk.indexOf(10,start))>=0){
          const line=chunk.subarray(start,end)
          if(line.length>limit)throw Error('line')
          if(line.length)apply(JSON.parse(decode.decode(line)),state,id,body,state.offset,u=>users.push(u),side,files)
          state.offset+=end-start+1
          start=end+1
        }
        pending=chunk.subarray(start)
        if(pending.length>limit)throw Error('line')
      }
      if(!state.header)throw Error('header')
      const tail=Buffer.alloc(compressed?0:Math.min(1024,state.offset))
      if(tail.length)await handle.read(tail,0,tail.length,state.offset-tail.length)
      const after=await stat(file)
      if(!sameFile(info,after)||after.size<info.size)throw Error('changed')
      if(compressed&&(after.size!==info.size||after.mtimeMs!==info.mtimeMs))throw Error('changed')
      last={...state,file,tail,info,compressed,unavailable:false,partial:pending.length!==0}
      for(const user of users)onUser?.(user)
      return last
    }catch{last=null;return unknown()}
    finally{await handle?.close().catch(()=>{})}
  }
}

export function activity(record,now=Date.now()) {
  if(record.sideCancelled && !record.turn && record.event==='unknown')return 'aborted'
  const age=now-record.at
  return record.event==='started' && record.at>0 && age>=0 && age<45000?'recent':record.event
}

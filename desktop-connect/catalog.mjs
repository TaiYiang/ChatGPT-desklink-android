import {uploadStore} from './uploads.mjs'
import {createConversations} from './conversations.mjs'
import {randomBytes} from 'node:crypto'

// A number belongs to a single membership for the life of this pairing. Never
// reassign a removed row to a different thread, even if the sort order changes.
export function createCatalog({index,mode='status',demo=false,names=true,desktop,queue,signal,now=Date.now}){
  if(!['status','read','write'].includes(mode))throw Error('selection')
  let next=1,groupId=1,contacts=new Map()
  const uploads=mode==='write'?uploadStore(now,signal):null
  const groups=new Map()
  const group=key=>{
    if(!groups.has(key))groups.set(key,groupId++)
    return groups.get(key)
  }
  const latest=new Map()
  let refreshing=false,backlog=[]
  async function drain(){
    if(refreshing)return
    refreshing=true
    try{
      while(backlog.length && !signal?.aborted){
        const slot=backlog.shift()
        if(contacts.get(slot.number)!==slot)continue
        try{slot.status=await slot.chat.status(0)}
        catch{slot.status={event:'unknown',unavailable:true}}
        finally{slot.queued=false}
        await new Promise(resolve=>setImmediate(resolve))
      }
    }finally{refreshing=false}
  }
  function sync(){
    if(signal?.aborted)throw Error('closed')
    const snapshot=index.directory?index.directory():index.list()
    if(!snapshot.available)throw Error('index')
    const projects=new Map((snapshot.projects||[]).map(p=>[p.id,p.name]))
    const active=new Map(),shown=new Set(),keys=new Set(),rows=[]
    for(const t of snapshot.threads){
      const g=t.projectId||'ungrouped'
      const project=t.projectName||(g==='ungrouped'?'未分组':'未命名项目')
      const key=JSON.stringify([t.id,g,t.projectAssociation,t.identity])
      keys.add(key)
      let slot=latest.get(key)
      if(!slot){
        slot={number:next++,status:{event:'unknown'}}
        latest.set(key,slot)
      }
      if(!slot.chat){
        const pins=t.pin?t.pin():index.pinSelection([{threadId:t.id,projectId:t.projectId}])
        if(pins){
          slot.pins=pins
          slot.chat=createConversations({items:[t],pins,mode,demo,names,desktop,queue,now,signal,uploads})
        }
      }
      active.set(slot.number,slot)
      if(slot.chat&&!slot.queued){
        slot.queued=true
        backlog.push(slot)
      }
      shown.add(g)
      const id=group(g)
      rows.push({number:slot.number,group:id,title:(t.side?'旁聊 · ':'')+(names?t.title:'会话 '+slot.number),
        ungrouped:g==='ungrouped',project:names?project:'项目 '+id,hint:t.projectAssociation==='workspace-hint',
        unavailable:!slot.chat,...slot.status})
    }
    for(const key of latest.keys())if(!keys.has(key))latest.delete(key)
    contacts=active
    for(const [key,name] of projects){
      if(shown.has(key))continue
      const id=group(key)
      rows.push({number:0,group:id,project:names?name:'项目 '+id,title:'',empty:true})
    }
    // Empty projects retain their desktop position. Rows within a group
    // keep their order and their stable authorization numbers.
    if(snapshot.ordered){
      const ranks=new Map([...projects.keys()].map((key,i)=>[group(key),i]))
      const order=row=>ranks.get(row.group)??projects.size
      rows.sort((a,b)=>order(a)-order(b))
    }
    // Send the names straight away, including when there are large history files.
    void drain()
    return rows
  }
  const missing=()=>({removed:true,receipt:'not-submitted'})

  return {
    mode,
    rows:sync,
    async handle(path,data,authorized){
      const n=data?.number
      if(signal?.aborted||!Number.isSafeInteger(n)||n<1||!authorized())throw Error('denied')
      const slot=contacts.get(n)
      const valid=()=>!signal?.aborted && authorized() && contacts.get(n)===slot && !!slot?.pins?.intact()
      if(!slot?.chat||!valid())return missing()
      try{
        const r=await slot.chat.handle(path,{...data,number:1},valid)
        if(!valid())return path==='send'?{number:n,receipt:r.receipt||'unconfirmed'}:missing()
        return {...r,number:n}
      }catch(e){
        if(!valid())return missing()
        throw e
      }
    }
  }
}

// Limit individual encrypted frames, including when routed via the HTTPS relay.
export function splitRows(rows,limit=47000){
  const pages=[[]]
  let size=0
  for(const row of rows){
    const n=Buffer.byteLength(JSON.stringify(row))+1
    if(size+n>limit){pages.push([]);size=0}
    pages.at(-1).push(row)
    size+=n
  }
  const batch=randomBytes(12).toString('hex')
  return pages.map((rows,index)=>({rows,batch,page:index,next:index+1<pages.length?index+1:0}))
}

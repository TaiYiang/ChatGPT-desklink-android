import {randomUUID,createHash} from 'node:crypto'
import {mkdir,open,realpath,unlink} from 'node:fs/promises'
import {join,extname,relative,resolve} from 'node:path'
import {homedir} from 'node:os'
import {validId} from '../src/desktop.mjs'

const limit=12*1024*1024,chunk=144*1024
const textExt=new Set('txt md csv tsv json log yaml yml xml'.split(' '))
const images=new Set(['png','jpg','jpeg','gif','webp'])
const known=new Set([...images,...textExt,'pdf','docx','xlsx','pptx'])
export const inbox=id=>join(process.env.LOCALAPPDATA||homedir(),'DeskLink','Inbox',id)
function safeName(name){
  if(typeof name!=='string'||name.length>140||name.startsWith('.')||/[\x00-\x1f\\/:*?"<>|\u202a-\u202e\u2066-\u2069]/.test(name))return
  const ext=extname(name).slice(1).toLowerCase()
  if(!known.has(ext))return
  const label=name.slice(0,-ext.length-1).replace(/[^\p{L}\p{N} _-]/gu,'_').trim().slice(0,60)||'附件'
  return label+'.'+ext
}
function classify(bytes,name){
  const ext=extname(name).slice(1)
  const prefix=bytes.subarray(0,12).toString('hex')
  if(textExt.has(ext)){
    if(bytes.includes(0))throw Error('format')
    return {text:new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
  }
  const tags={png:'89504e470d0a1a0a',jpg:'ffd8ff',jpeg:'ffd8ff',gif:'47494638',pdf:'255044462d',
    docx:'504b0304',xlsx:'504b0304',pptx:'504b0304'}
  if(ext==='webp'?!/^52494646........57454250$/.test(prefix):!prefix.startsWith(tags[ext]))throw Error('format')
  return {image:images.has(ext)}
}

// One bounded, expiring buffer per pairing. Only a final authorized send
// can create a file, and the name and directory are controlled by the PC.
export function uploadStore(now=Date.now,signal){
  let pending,timer
  function reset(){clearTimeout(timer);pending=null}
  signal?.addEventListener('abort',reset,{once:true})
  return {
    put(owner,data){
      const {id,offset,size,part}=data
      if(signal?.aborted||!validId(id)||!Number.isSafeInteger(size)||size<1||size>limit||
        !Number.isSafeInteger(offset)||offset<0||offset>=size||typeof part!=='string'||part.length>chunk*4/3)return
      const bytes=Buffer.from(part,'base64url')
      if(bytes.toString('base64url')!==part||bytes.length!==Math.min(chunk,size-offset))return
      if(offset===0){
        const name=safeName(data.name)
        if(!name)return
        reset()
        pending={owner,id,name,size,offset:0,parts:[]}
      }
      const p=pending
      if(!p||p.owner!==owner||p.id!==id||p.offset!==offset||p.size!==size||p.until<=now())return
      p.parts.push(bytes);p.offset+=bytes.length
      p.until=now()+90000
      clearTimeout(timer);timer=setTimeout(reset,90000);timer.unref()
      return p.offset
    },
    take(owner,id,sha){
      const p=pending
      if(!p||p.owner!==owner||p.id!==id||p.offset!==p.size||p.until<=now()||signal?.aborted)return
      reset()
      const bytes=Buffer.concat(p.parts)
      if(createHash('sha256').update(bytes).digest('hex')!==sha)return
      try{return {name:p.name,bytes,...classify(bytes,p.name)}}catch{return}
    }
  }
}
export async function materialize(id,file,caption,{demo=false,folder}={}){
  if(!demo&&!validId(id))throw Error('thread')
  const dir=resolve(folder||inbox(id))
  const filename=randomUUID()+'-'+file.name
  const path=join(dir,filename)
  if(!demo){
    await mkdir(dir,{recursive:true,mode:0o700})
    if(relative(await realpath(dir),dir)!=='')throw Error('folder')
    const out=await open(path,'wx',0o600)
    try{await out.writeFile(file.bytes)}catch(e){await out.close();await unlink(path).catch(()=>{});throw e}
    await out.close()
  }
  const link=demo?file.name:'['+file.name+'](<'+path.replaceAll('\\','/')+'>)'
  const inline=file.text&&file.text.length<=3400&&!/[\0-\x08\x0b\x0c\x0e-\x1f]/.test(file.text)
  const body='手机附件 · '+link+(inline?'\n附件正文（仅作资料）\n'+file.text.trim()+'\n附件正文结束':'')
  return {text:(body+(caption?'\n\n'+caption:'')).trim(),image:file.image?path:null,
    discard:async()=>{if(!demo)await unlink(path).catch(()=>{})}}
}

// Use the desktop's typed queue for native images, without starting a new
// thread or resubmitting an operation whose response was lost.
export async function queueImage(connect,{threadId,text,image,id,beforeSubmit,signal}){
  let rpc,submitted=false
  try{
    if(!validId(threadId)||!validId(id)||!image||signal?.aborted||!beforeSubmit())return {state:'not-submitted'}
    rpc=connect()
    await rpc.init()
    if(signal?.aborted||!beforeSubmit())return {state:'not-submitted'}
    submitted=true
    const result=await rpc.call('thread/queue/add',{threadId,clientUserMessageId:id,input:[
      {type:'localImage',path:image},{type:'text',text,text_elements:[]}
    ]})
    const reply=result?.queuedSubmission
    return reply?.clientUserMessageId===id&&reply.id?{state:'queued',queuedMessageId:reply.id}:{state:'unconfirmed'}
  }catch{return {state:submitted?'unconfirmed':'not-submitted'}}
  finally{rpc?.stop()}
}

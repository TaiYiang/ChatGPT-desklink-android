import {inbox} from './uploads.mjs'
import {randomBytes} from 'node:crypto'
import {open,realpath,stat} from 'node:fs/promises'
import {isAbsolute,relative,sep,extname,basename,resolve,join} from 'node:path'
import {tmpdir,homedir} from 'node:os'

const formats=new Map(Object.entries({'.jpg':'image','.jpeg':'image','.png':'image','.webp':'image','.gif':'image',
  '.pdf':'pdf','.txt':'text','.md':'text','.json':'text','.tsv':'text','.yml':'text','.csv':'text','.log':'text','.html':'text','.js':'text','.mjs':'text',
  '.java':'text','.ts':'text','.py':'text','.rs':'text','.cs':'text','.css':'text','.xml':'text','.yaml':'text'}))
const sizeLimit=12*1024*1024
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.ctimeMs===b.ctimeMs&&a.mtimeMs===b.mtimeMs
const inside=(base,p)=>{
  const rel=relative(base,p)
  return rel && !isAbsolute(rel)&&!rel.split(sep).some(part=>part.startsWith('.')||part==='node_modules'||part.includes(':'))
}
const absent={unavailable:true}
export function library(workspace,id){
  const refs=new Map(),bySource=new Map()
  const add=(source,kind,name,bytes)=>{
    if(bySource.has(source))return bySource.get(source)
    const ref={key:randomBytes(18).toString('base64url'),name,kind}
    bySource.set(source,ref)
    refs.set(ref.key,{source,bytes,kind})
    return ref
  }
  function link(value,attachment=false){
    if(typeof value!=='string'||!value)return
    if(/^https?:\/\/.{1,4096}$/i.test(value)){
      try{const url=new URL(value);if(!url.username&&!url.password)return {kind:'web',url:url.href,name:url.hostname}}catch{}
      return
    }
    if(attachment&&/^data:image\/(png|jpeg|gif|webp);base64,/i.test(value)&&value.length<=sizeLimit*4/3+64){
      const bytes=Buffer.from(value.slice(value.indexOf(',')+1),'base64')
      if(bytes.length>0&&bytes.length<=sizeLimit)return add(value,'image','会话图片',bytes)
      return
    }
    if(value.length>2048)return
    try{value=decodeURIComponent(value.replace(/^<|>$/g,'').replace(/#L\d+(?:C\d+)?$/,''))}catch{return}
    value=value.replace(/^\/(?=[a-z]:[\\/])/i,'')
    if(/^(?:[\\/]{2}|[a-z]+:\/\/)|[\x00-\x1f]/i.test(value)||value.slice(2).includes(':'))return
    const received=inbox(String(id||'unknown'))
    if(!workspace&&!isAbsolute(value))return
    const file=resolve(workspace||received,value)
    const mobile=/^[a-f0-9-]{36}$/i.test(id)&&relative(received,file)===basename(file)&&/^[0-9a-f-]{36}-/i.test(basename(file))
    if(!workspace&&!mobile)return
    const kind=formats.get(extname(file).toLowerCase())
    if(!kind||basename(file).startsWith('.')||/^(?:credentials?|secrets?|tokens?|passwords?|private[-_]?key|id_rsa)(?:[.-]|$)/i.test(basename(file)))return
    const clipboard=attachment&&/^codex-clipboard-[\da-f-]{36}\.(?:png|jpe?g|webp)$/i.test(basename(file))&&relative(tmpdir(),file)===basename(file)
    const generated=join(process.env.CODEX_HOME||join(homedir(),'.codex'),'generated_images',id)
    const base=mobile?received:clipboard?tmpdir():inside(generated,file)?generated:workspace
    if(!inside(base,file))return
    const ref=add(file,kind,basename(file).slice(0,140))
    refs.get(ref.key).base=base
    return ref
  }
  function project(item,at){
    const content=Array.isArray(item.content)?item.content:[]
    const role=item.type==='UserMessage'?'user':item.type==='AgentMessage'?
      ({commentary:'progress',final_answer:'assistant'})[item.phase]:null
    const parts=[],links=[]
    function attach(s,native=false){
      const a=link(s,native)
      if(a&&!links.some(b=>a.key?b.key===a.key:b.url===a.url))links.push(a)
    }
    if(typeof role==='string'){
      for(const c of content){
        if(['Text','text'].includes(c?.type)&&typeof c.text==='string')parts.push(c.text)
        if(['localImage','local_image','LocalImage','image','Image','image_url','ImageUrl'].includes(c?.type))
          attach(c.path||c.url||c.image_url?.url||c.image_url||c.data,true)
      }
      const text=parts.join('\n').trim()
      for(const m of text.matchAll(/!?\[[^\]\n]{0,512}\]\((<[^>\n]+>|[^)\n]{1,2048})\)/g))attach(m[1])
      return text||links.length?{role,text,at,...(links.length?{links}:{})}:null
    }
    if(item.type==='ImageView'||item.type==='ImageGeneration'){
      attach(item.path||item.savedPath||item.saved_path,true)
      if(!links.length&&typeof item.result==='string'&&item.result.length<=sizeLimit*4/3)attach('data:image/png;base64,'+item.result,true)
      if(links.length)return {role:'progress',text:'图片',at,links}
      return {role:'progress',text:'图片已失效或不在共享范围内',at}
    }
    if(item.type==='ContextCompaction')return {role:'progress',text:'已压缩上下文',at}
    if(item.type==='WebSearch'&&typeof item.query==='string')return {role:'progress',text:'搜索 · '+item.query,at}
    if(item.type==='FileChange'&&Array.isArray(item.changes)){
      for(const change of item.changes)attach(change?.path)
      return {role:'progress',text:'文件变更 · '+item.changes.length+' 项',at,links}
    }
    return null
  }
  // The phone can request only an opaque reference emitted by this thread.
  async function chunk(key,offset){
    const entry=refs.get(key)
    if(!entry||!Number.isSafeInteger(offset)||offset<0)return absent
    let handle
    try{
      let size,bytes
      if(entry.bytes){size=entry.bytes.length;bytes=entry.bytes.subarray(offset,offset+45000)}
      else{
        const file=await realpath(entry.source)
        if(relative(file,entry.source)!==''||!inside(await realpath(entry.base),file))return absent
        const meta=await stat(file)
        if(!meta.isFile()||meta.size<1||meta.size>sizeLimit||offset>=meta.size||meta.nlink>1)return absent
        if(entry.stamp&&!same(meta,entry.stamp))return absent
        handle=await open(file,'r')
        if(!same(meta,await handle.stat()))return absent
        entry.stamp=meta;size=meta.size
        bytes=Buffer.alloc(Math.min(45000,size-offset))
        if((await handle.read(bytes,0,bytes.length,offset)).bytesRead!==bytes.length||!same(meta,await handle.stat()))return absent
      }
      if(!bytes.length)return absent
      return {key,offset,size,data:bytes.toString('base64')}
    }catch{return absent}
    finally{await handle?.close().catch(()=>{})}
  }
  return {project,chunk}
}

// Bound each encrypted response without cutting the history or a Unicode pair.
export function appendMessage(list,message){
  let {text,links=[],...base}=message
  do{
    let cut=Math.min(text.length,6000)
    if(cut<text.length&&/[\uD800-\uDBFF]/.test(text[cut-1]))cut--
    const row={...base,text:text.slice(0,cut)}
    text=text.slice(cut)
    let size=Buffer.byteLength(JSON.stringify(row))
    while(links.length&&size+Buffer.byteLength(JSON.stringify(links[0]))<43000){
      const ref=links[0];links=links.slice(1)
      ;(row.links??=[]).push(ref)
      size+=Buffer.byteLength(JSON.stringify(ref))+1
    }
    list.push(row)
  }while(text.length||links.length)
}
export function page(messages,before=messages.length){
  if(!Number.isSafeInteger(before)||before<0||before>messages.length)return {unavailable:true}
  let start=before,bytes=0
  while(start>0&&before-start<24){
    bytes+=Buffer.byteLength(JSON.stringify(messages[start-1]))+1
    if(bytes>57000)break
    start--
  }
  return {messages:messages.slice(start,before),before:start,total:messages.length}
}

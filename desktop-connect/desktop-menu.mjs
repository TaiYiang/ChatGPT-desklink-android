import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {validId} from '../src/desktop.mjs'
import {createLocalIndex} from '../src/local-index.mjs'
const installed=typeof DESKLINK_INSTALLED!=='undefined'&&DESKLINK_INSTALLED
const script=fileURLToPath(new URL((typeof DESKLINK_INSTALLED!=='undefined'&&DESKLINK_INSTALLED)?'./DeskLink.Menu.exe':'./desktop-menu.ps1',import.meta.url))
let inUse=false
export function menuGate({op,allowed,checkIdle,sameTarget}){
  let opened=false,submitted=false
  return {
    get submitted(){return submitted},
    async permit(stage){
      if(submitted||!allowed()||!sameTarget())return false
      if(stage==='OPEN'){
        if(opened||!['options','model','answer'].includes(op))return false
        opened=true
      }else if(stage!=='READY'||!['model','compact','answer'].includes(op))return false
      if(!await checkIdle()||!allowed()||!sameTarget()||submitted)return false
      if(stage==='READY')submitted=true
      return true
    }
  }
}
export async function menuControl(pid,threadId,op,model,allowed,signal,checkIdle=allowed){
  if(!validId(threadId)||inUse||signal.aborted||!allowed()||!['model','options','compact','answer'].includes(op))return {result:'blocked'}
  const index=createLocalIndex({sidebar:true})
  function getTitle(){
    const {threads}=index.directory()
    const thread=threads.find(t=>t.id===threadId)
    if(!thread||thread.side||!thread.title||thread.title==='Untitled conversation'||threads.filter(t=>t.title.toLowerCase()===thread.title.toLowerCase()).length!==1)return null
    return thread.title
  }
  const title=getTitle()
  if(!title||(op==='model'&&(typeof model!=='string'||!model.trim()||model.length>110)))return {result:'blocked'}
  inUse=true
  try{
    return await new Promise(resolve=>{
      let ended=false
      const gate=menuGate({op,allowed:()=>!ended&&!signal.aborted&&allowed(),checkIdle,sameTarget:()=>title===getTitle()})
      const ps=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
      const child=spawn(installed?script:ps,installed?[]:['-NoProfile','-NonInteractive','-File',script],{windowsHide:true,stdio:['pipe','pipe','ignore'],signal})
      const failure=()=>{ended=true;resolve({result:gate.submitted?'unconfirmed':'unavailable'})}
      const timer=setTimeout(()=>{child.kill();failure()},8500)
      child.once('error',failure);child.stdin.on('error',failure)
      child.once('close',()=>{clearTimeout(timer);failure()})
      child.stdout.setEncoding('utf8')
      createInterface({input:child.stdout}).on('line',async line=>{
        try{
          if(line==='SELECT'&&op==='answer'){
            const valid=allowed()&&title===getTitle()&&await checkIdle()&&allowed()&&title===getTitle()
            if(!ended)child.stdin.write(valid?'select\n':'stop\n')
            return
          }
          if(line==='OPEN'||line==='READY'){
            const go=await gate.permit(line)
            if(ended)return
            if(!go){
              child.stdin.end('stop\n')
              ended=true
              resolve({result:'blocked'})
            }else if(line==='OPEN')child.stdin.write('open\n')
            else child.stdin.end('go\n')
            return
          }
          const result=JSON.parse(line)
          if(!['ready','changed','started','unconfirmed','unavailable','blocked','loading','not-idle','submitted'].includes(result.result))return
          if(result.result==='ready'&&(!Array.isArray(result.models)||result.models.length>100))return
          if(!allowed()||signal.aborted||title!==getTitle())return failure()
          if(result.result==='submitted'&&(!gate.submitted||op!=='answer'))return failure()
          if(result.result==='changed'&&(!gate.submitted||result.model!==model))return failure()
          ended=true
          resolve(result)
        }catch{child.kill();failure()}
      })
      child.stdin.write(JSON.stringify({pid,threadId,title,op,model})+'\n')
    })
  }finally{inUse=false}
}

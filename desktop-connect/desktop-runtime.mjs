import {recallQueued} from './recall.mjs'
import {queueImage} from './uploads.mjs'
import {menuControl} from './desktop-menu.mjs'
import {control,proxy,interruptTurn} from './controls.mjs'
import { execFileSync } from 'node:child_process'
import { dirname,join,win32 } from 'node:path'
import { openDesktopHost } from '../src/windows-host.mjs'
import { queueDesktopMessage,resolveDesktopCodex } from '../src/desktop-queue.mjs'

// Navigation is only a pre-submit fallback. A lost acknowledgement is final.
export async function routeControl({connect,menu,id,action,model,valid,checkIdle=valid}){
  const reply=await control(connect,id,action,model,valid,checkIdle)
  if(!['unavailable','needs-open'].includes(reply.result))return reply
  if(!valid()||!await checkIdle()||!valid())return {result:'blocked'}
  return menu()
}

// Bind to the app-server bundled with the running desktop, including versioned installs.
// The generic entry in bin can be a stale copy without queue support.
export async function desktopRuntime(signal){
  const host=openDesktopHost()
  try{
    const ps=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
    const query=String.raw`
      [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
      $session=(Get-Process -Id $PID).SessionId
      $apps=@(Get-Process -Name ChatGPT,Codex -ErrorAction SilentlyContinue |
        Where-Object { $_.SessionId -eq $session -and $_.MainWindowHandle -ne 0 -and
          $_.Path -match '\\WindowsApps\\OpenAI\.Codex_[^\\]+\\app\\(ChatGPT|Codex)\.exe$' })
      if ($apps.Count -ne 1) {exit 2}
      $family=@(Get-Process -Name ChatGPT,Codex -ErrorAction SilentlyContinue |
        Where-Object { $_.SessionId -eq $session -and $_.Path -eq $apps[0].Path } |
        Select-Object -ExpandProperty Id)
      Get-CimInstance Win32_Process -Filter "Name='codex.exe'" |
        Where-Object { $family -contains $_.ParentProcessId -and $_.CommandLine -match '\bapp-server\b' } |
        Select-Object -ExpandProperty ExecutablePath -Unique
    `
    const opts={encoding:'utf8',windowsHide:true,timeout:8500}
    const path=execFileSync(ps,['-NoProfile','-NonInteractive','-Command',query],opts).trim()
    if(!win32.isAbsolute(path)||/[\r\n;]/.test(path))throw Error('desktop')
    const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toLowerCase()!=='path'))
    env.PATH=dirname(path)
    const resolved=await resolveDesktopCodex({env,signal})
    if(!resolved || resolved.toLowerCase()!==path.toLowerCase() || signal.aborted || !host.alive())throw Error('desktop')
    const help=execFileSync(resolved,['queue','--help'],opts)
    if(!/Usage: codex queue .*--thread .*--message/.test(help))throw Error('desktop')
    // Keep the rest of the ordinary desktop environment for the actual process.
    env.PATH+=';'+process.env.PATH
    return {...host,recall(threadId,queueId,allowed){
      return recallQueued(()=>proxy(resolved,signal),threadId,queueId,()=>!signal.aborted&&host.alive()&&allowed())
    },interrupt(id,turn,allowed,checkTurn){
      return interruptTurn(()=>proxy(resolved,signal),id,turn,()=>!signal.aborted&&host.alive()&&allowed(),checkTurn)
    },async answer(id,choices,allowed,check){
      const valid=()=>!signal.aborted&&host.alive()&&allowed()
      if(!valid()||!await check())return {result:'blocked'}
      return menuControl(host.pid,id,'answer',choices,valid,signal,check)
    },async control(id,action,model,allowed,checkIdle=allowed){
      const valid=()=>!signal.aborted&&host.alive()&&allowed()
      return routeControl({connect:()=>proxy(resolved,signal),id,action,model,valid,checkIdle,
        menu:()=>menuControl(host.pid,id,action,model,valid,signal,checkIdle)})
    },queue:options=>options.image?queueImage(()=>proxy(resolved,signal),options):queueDesktopMessage({...options,env})}
  }catch(error){host.close();throw error}
}

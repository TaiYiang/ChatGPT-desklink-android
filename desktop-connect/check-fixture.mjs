// Opt-in transport smoke test. No Codex modules, real identifiers or user data.
import { createChannel, projectLabels } from './channel.mjs'
import { createInterface } from 'node:readline'
import { createDemoIndex } from './demo.mjs'
if(process.stdout.isTTY || process.argv.length!==3 || process.argv[2]!=='--fixture-pipe')process.exit(1)
const lines=createInterface({input:process.stdin})
let channel, code
const report=msg=>process.stdout.write(JSON.stringify(msg)+'\n')
function end(){
  channel?.close()
  clearTimeout(watchdog)
  lines.close()
  process.stdin.destroy()
}
const watchdog=setTimeout(end,125000)
lines.once('close',end)
lines.on('line',s=>{
  if(s==='stop')end()
  else if(s.startsWith('approve:')&&s.slice(8)===code)channel.approve(code)
})
try{
  const index=createDemoIndex()
  const fake=index.list().threads
  const pins=index.pinSelection(fake.map(t=>({threadId:t.id,projectId:t.projectId})))
  channel=await createChannel({pins,labels:projectLabels(fake,true),hours:1,demo:true,notify(msg){
    if(msg.phase==='pending'){code=msg.match;report({match:code})}
    if(msg.phase==='closed')lines.close()
  }})
  report({invite:channel.invite(channel.local).url})
}catch(error){
  report({error:/^[a-z]{1,18}$/.test(error.message)?error.message:'closed'})
  end()
}

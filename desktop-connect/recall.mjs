import {validId} from '../src/desktop.mjs'

// Delete by the desktop receipt only. The desktop atomically decides whether
// that item is still queued. A started turn must never be interrupted here.
export async function recallQueued(connect,threadId,queueId,allowed){
  if(!validId(threadId)||!validId(queueId)||!allowed())return 'blocked'
  let rpc,submitted=false
  try{
    rpc=connect()
    await rpc.init()
    if(!allowed())return 'blocked'
    submitted=true
    const response=await rpc.call('thread/queue/delete',{threadId,queuedSubmissionId:queueId})
    if(response?.deleted===true)return 'recalled'
    if(response?.deleted===false)return 'gone'
    return 'unconfirmed'
  }catch{return submitted?'unconfirmed':'unavailable'}
  finally{rpc?.stop()}
}

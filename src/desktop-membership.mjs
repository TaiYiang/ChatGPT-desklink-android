import {DatabaseSync} from 'node:sqlite'
import {realpathSync,existsSync} from 'node:fs'
import path from 'node:path'
import {validId} from './desktop.mjs'

// The desktop stores sidebar project IDs separately from state_5.sqlite.
// Only use current local memberships. Cached entries never create a thread.
export function desktopMembership(home,projects){
  const filename='.codex-global-state.sqlite',file=path.join(home,filename)
  if(!existsSync(file))return null
  let db
  try{
    if(path.relative(realpathSync.native(home),realpathSync.native(file))!==filename)throw Error('settings')
    db=new DatabaseSync(file,{readOnly:true})
    const settings=new Map(db.prepare(
      "SELECT key,value FROM settings WHERE scope='global' AND key IN (?,?,?,?,?)"
    ).all('thread-project-assignments','thread-project-membership-host-ids','projectless-thread-ids',
      'app-server-project-id-by-legacy-project-id-by-host','project-order').map(x=>[x.key,JSON.parse(x.value)]))
    const assignments=settings.get('thread-project-assignments')||{}
    const hosts=settings.get('thread-project-membership-host-ids')||{}
    const none=new Set(settings.get('projectless-thread-ids')||[])
    const mappings=settings.get('app-server-project-id-by-legacy-project-id-by-host')||{}
    const normalize=s=>process.platform==='win32'?path.normalize(s).toLowerCase():path.normalize(s)
    const local=Object.keys(mappings).find(k=>k.startsWith('local:')&&normalize(k.slice(6))===normalize(home))
    const aliases=local ? mappings[local]||{} : {}
    const resolve=id=>validId(id)?projects.get(aliases[id])||projects.get(id):null
    const rank=new Map()
    for(const id of settings.get('project-order')||[]){
      const project=resolve(id)
      if(project&&!rank.has(project.id))rank.set(project.id,rank.size)
    }
    return {
      order:id=>rank.get(id)??Number.MAX_SAFE_INTEGER,
      assignment(id){
        if(hosts[id]!=null&&hosts[id]!=='local')return {remote:true}
        const assignment=assignments[id]
        if(assignment?.projectKind && assignment.projectKind!=='local')return {remote:true}
        if(assignment?.projectKind==='local'&&validId(assignment.projectId)){
          return {project:resolve(assignment.projectId)||null}
        }
        if(none.has(id))return {project:null}
        return null
      }
    }
  }finally{db?.close()}
}

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {zstdCompressSync} from 'node:zlib'
import {once} from 'node:events'
import {createLocalIndex} from '../src/local-index.mjs'
import {locateLocalRecord} from '../src/local-records.mjs'
import {createCatalog} from '../desktop-connect/catalog.mjs'
import {createReader} from '../desktop-connect/activity.mjs'
import {createRelay} from '../relay/server.mjs'

function history(t) {
  const home=mkdtempSync(join(tmpdir(),'dl-history-'))
  const db=new DatabaseSync(join(home,'state_5.sqlite'))
  const settings=new DatabaseSync(join(home,'.codex-global-state.sqlite'))
  t.after(()=>{db.close();settings.close();rmSync(home,{recursive:true,force:true})})
  db.exec('CREATE TABLE projects(id TEXT,name TEXT);CREATE TABLE project_roots(project_id TEXT,path TEXT);CREATE TABLE threads(id TEXT,title TEXT,cwd TEXT,project_id TEXT,originator TEXT,archived INTEGER,source TEXT,thread_source TEXT,attached_thread_parent_id TEXT,agent_path TEXT,rollout_path TEXT)')
  settings.exec('CREATE TABLE settings(scope TEXT,key TEXT PRIMARY KEY,value TEXT)')
  const save=(key,obj)=>settings.prepare("INSERT OR REPLACE INTO settings VALUES ('global',?,?)").run(key,JSON.stringify(obj))
  const project=randomUUID(),empty=randomUUID(),alias=randomUUID()
  const addProject=db.prepare('INSERT INTO projects VALUES (?,?)')
  addProject.run(project,'Active')
  addProject.run(empty,'Empty')
  db.prepare('INSERT INTO project_roots VALUES (?,?)').run(empty,home)
  save('project-order',[empty,alias])
  save('app-server-project-id-by-legacy-project-id-by-host',{['local:'+home]:{[alias]:project},remote:{[alias]:empty}})
  const date=join('sessions','2025','12','17')
  mkdirSync(join(home,date),{recursive:true})
  function add({legacy=false,parent=null,archived=0,source='user',title='older',agent=null}={}){
    const id=randomUUID(),name='rollout-2025-12-17-'+id+'.jsonl'
    db.prepare("INSERT INTO threads VALUES (?,?,?,NULL,?,?,'vscode',?,?,?,?)")
      .run(id,title,home,legacy?'codex_work_desktop':'Codex Desktop',archived,source,parent,agent,join(home,'old',date,name))
    return {id,file:join(home,date,name+'.zst')}
  }
  const index=createLocalIndex({home,sidebar:true})
  const assign=(...threads)=>save('thread-project-assignments',Object.fromEntries(threads.map(t=>[t.id,{projectKind:'local',projectId:alias}])))
  return {db,home,index,add,save,assign,project,empty,alias,settings}
}
function log({id,file},events) {
  const rows=[{type:'session_meta',payload:{id}},...events.map(payload=>({type:'event_msg',timestamp:'2025-12-17T00:00:00Z',payload}))]
  writeFileSync(file,zstdCompressSync(Buffer.from(rows.map(row=>JSON.stringify(row)+'\n').join(''))))
}
test('full directory follows local legacy ID mapping and order, retaining idle chats but excluding archived and internal rows',async t=>{
  const {index,add,assign,project,empty,save,home,db,settings}=history(t)
  const old=add({legacy:true}),side=add({parent:old.id,title:'side'}),none=add({title:'none'}),remote=add()
  const archived=add({archived:1})
  add({agent:'/child'})
  add({source:'agent_created_thread',parent:old.id})
  assign(old,side,remote,archived,{id:randomUUID()})
  save('thread-project-membership-host-ids',{[remote.id]:'remote'})
  save('projectless-thread-ids',[none.id])
  const snapshot=index.directory()
  assert.deepEqual(snapshot.projects.map(p=>p.id),[empty,project])
  assert.deepEqual(new Set(snapshot.threads.map(r=>r.id)),new Set([side.id,old.id,none.id]))
  assert.equal(snapshot.threads.at(-1).projectId,null)
  const find=id=>snapshot.threads.find(r=>r.id===id)
  assert.equal(find(old.id).projectId,project)
  assert.equal(find(old.id).projectAssociation,'sidebar')
  assert.equal(find(side.id).side,true)
  assert.ok(!createLocalIndex({home}).list().threads.some(r=>[old.id,side.id].includes(r.id)))
  const rows=createCatalog({index,demo:true}).rows()
  assert.deepEqual(rows.map(r=>r.project),['Empty','Active','Active','未分组'])
  assert.ok(rows[0].empty)
  assert.ok(rows.some(r=>r.title==='旁聊 · side'))
  const pin=find(old.id).pin(),other=find(side.id).pin()
  assert.ok(pin.intact()&&other.intact())
  db.prepare('UPDATE threads SET attached_thread_parent_id=? WHERE id=?').run(randomUUID(),side.id)
  assert.equal(other.intact(),false)
  assign(side)
  assert.equal(pin.intact(),false)
  assign(old)
  assert.equal(pin.intact(),true)
  db.prepare("UPDATE threads SET originator='Codex Desktop' WHERE id=?").run(old.id)
  assert.equal(pin.intact(),false)
  settings.exec("UPDATE settings SET value='bad' WHERE key='thread-project-assignments'")
  assert.equal(index.directory().available,false)
})
test('an idle compressed log at the exact original date is readable, cached and rechecked',async t=>{
  const {index,add,assign,db}=history(t)
  const old=add({legacy:true})
  assign(old)
  const turn_id=randomUUID()
  log(old,[{type:'task_started',turn_id},{type:'item_completed',turn_id,thread_id:old.id,item:{type:'UserMessage',content:[{type:'Text',text:'safe'}]}},{type:'task_complete',turn_id}])
  const pin=index.directory().threads[0].pin()
  const locate=()=>pin.locate(0)
  assert.equal(locate().compressed,true)
  const read=createReader(old.id,true)
  const record=await read(locate())
  assert.equal(record.event,'completed')
  assert.equal(record.messages[0].text,'safe')
  assert.equal(await read(locate()),record)
  assert.equal((await createReader(randomUUID(),true)(locate())).unavailable,true)
  const catalog=createCatalog({index,mode:'read'})
  const row=catalog.rows().find(r=>!r.empty)
  const view=()=>catalog.handle('chat',row,()=>true)
  assert.equal((await view()).messages[0].text,'safe')
  writeFileSync(old.file,'not a zstd log')
  const invalid=await read(locate())
  assert.equal(invalid.unavailable,true)
  assert.deepEqual(invalid.messages,[])
  assert.equal((await view()).unavailable,true)
  db.exec('UPDATE threads SET archived=1')
  assert.equal((await view()).removed,true)
  assert.equal(locate(),null)
})
test('archiving only the root removes aborted and nested side chats and revokes their old numbers',async t=>{
  const {home,index,add,assign,db,project}=history(t)
  const root=add({legacy:true,title:'root'})
  const side=add({parent:root.id,title:'side'})
  const nested=add({parent:side.id,title:'nested'})
  const other=add({title:'root'}),keep=add({parent:other.id,title:'side'})
  const missingLog=add({title:'idle'})
  assign(root,side,nested,other,keep,missingLog)
  for(const item of [side,keep])log(item,[{type:'turn_aborted',turn_id:randomUUID()}])
  const turn_id=randomUUID()
  log(nested,[{type:'task_started',turn_id},{type:'task_complete',turn_id}])
  const catalog=createCatalog({index,mode:'write',desktop:{alive:()=>true},queue:()=>assert.fail('unexpected send')})
  const before=index.directory().threads
  const rows=catalog.rows().filter(r=>!r.empty)
  const row=item=>rows[before.findIndex(t=>t.id===item.id)]
  const pin=item=>before.find(t=>t.id===item.id).pin()
  const sidePin=pin(side),nestedPin=pin(nested)
  const locate=()=>locateLocalRecord(home,{hostId:'local',threadId:nested.id,projectId:project,
    panel:true,workspace:home,pinnedAssociation:'sidebar',pinnedParent:side.id,pinnedSource:'user'})
  assert.equal(locate().compressed,true)
  const chat=item=>catalog.handle('chat',row(item),()=>true)
  assert.equal((await chat(side)).event,'aborted')
  const {ticket}=await chat(nested)
  assert.ok(ticket)
  const archive=db.prepare('UPDATE threads SET archived=? WHERE id=?')
  archive.run(1,root.id)
  // A phone can still have the previous snapshot and a valid-looking send ticket.
  assert.equal(sidePin.intact(),false)
  assert.equal(nestedPin.locate(0),null)
  assert.equal(locate().reason,'unavailable')
  assert.equal((await chat(side)).removed,true)
  const send=()=>catalog.handle('send',{number:row(nested).number,ticket,id:randomUUID(),text:'test'},()=>true)
  assert.equal((await send()).receipt,'not-submitted')
  assert.deepEqual(new Set(index.directory().threads.map(t=>t.id)),new Set([other.id,keep.id,missingLog.id]))
  const current=catalog.rows().filter(r=>!r.empty)
  assert.deepEqual(new Set(current.map(r=>r.number)),new Set([other,keep,missingLog].map(t=>row(t).number)))
  assert.equal((await chat(keep)).event,'aborted')
  archive.run(0,root.id)
  const restored=catalog.rows().filter(r=>!r.empty)
  assert.equal(restored.length,rows.length)
  assert.ok(!restored.some(r=>[row(side).number,row(nested).number].includes(r.number)))
  assert.equal((await send()).receipt,'not-submitted')
  archive.run(1,side.id)
  const ids=new Set(index.directory().threads.map(t=>t.id))
  assert.ok(ids.has(root.id)&&!ids.has(side.id)&&!ids.has(nested.id))
})
test('a cancelled side chat with no start shows its event but cannot issue a send ticket',async t=>{
  const {index,add,assign}=history(t)
  const side=add({parent:randomUUID()})
  assign(side)
  const turn_id=randomUUID()
  log(side,[{type:'turn_aborted',turn_id}])
  const catalog=createCatalog({index,mode:'write',desktop:{alive:()=>true},queue:()=>assert.fail('unexpected send')})
  const row=catalog.rows().find(r=>!r.empty)
  const chat=await catalog.handle('chat',row,()=>true)
  assert.equal(chat.event,'aborted')
  assert.equal(chat.enabled,false)
  assert.equal(chat.ticket,undefined)
  assert.equal((await catalog.handle('send',{...row,text:'test',id:randomUUID()},()=>true)).receipt,'not-submitted')
  const locate=()=>({file:side.file,info:statSync(side.file),compressed:true})
  assert.equal((await createReader(side.id,true)(locate())).unavailable,true)
  for(const events of [
    [{type:'turn_aborted',turn_id,thread_id:randomUUID()}],
    [{type:'task_started',turn_id},{type:'turn_aborted',turn_id:randomUUID()}],
    [{type:'turn_aborted',turn_id:'bad'}]
  ]){
    log(side,events)
    assert.equal((await createReader(side.id,true,true)(locate())).unavailable,true)
  }
})
test('relay health is public, has no room information and cannot be used as a POST endpoint',async t=>{
  const server=createRelay('x'.repeat(44))
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.closeAllConnections();server.close()})
  const base='http://127.0.0.1:'+server.address().port
  const res=await fetch(base+'/healthz')
  assert.equal(res.status,200)
  assert.equal(res.headers.get('cache-control'),'no-store')
  assert.equal(await res.text(),'desklink-ok\n')
  assert.equal((await fetch(base+'/healthz',{method:'POST'})).status,404)
  assert.equal((await fetch(base+'/')).status,404)
})

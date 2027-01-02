import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {createCatalog,splitRows} from '../desktop-connect/catalog.mjs'
import {createLocalIndex} from '../src/local-index.mjs'
import {fixture} from '../android-app/check/fixture.mjs'
import {createDemoIndex} from '../desktop-connect/demo.mjs'
import {createChannel} from '../desktop-connect/channel.mjs'

test('directory includes empty projects and ungrouped conversations beyond the previous 20 row cap',()=>{
  const {catalog}=fixture()
  const rows=catalog.rows()
  assert.equal(rows.filter(r=>!r.empty).length,261)
  assert.equal(rows.filter(r=>r.ungrouped).length,1)
  assert.equal(rows.at(-1).empty,true)
  const pages=splitRows(rows)
  assert.ok(pages.length>1)
  assert.deepEqual(pages.flatMap(p=>p.rows),rows)
  pages.forEach((page,i)=>{
    assert.equal(page.batch,pages[0].batch)
    assert.equal(page.page,i)
    assert.equal(page.next,i+1<pages.length?i+1:0)
    assert.ok(Buffer.byteLength(JSON.stringify(page))<48000)
  })
  assert.notEqual(pages[0].batch,splitRows(rows)[0].batch)
  assert.deepEqual(splitRows([])[0].rows,[])
})
test('reordering, additions, archive and project moves cannot redirect a send',async()=>{
  const index=createDemoIndex(),threads=index.list().threads
  const catalog=createCatalog({index,demo:true,mode:'write'})
  const first=catalog.rows()[0]
  const rpc=(path,data)=>catalog.handle(path,data,()=>true)
  const message={number:first.number,ticket:(await rpc('chat',first)).ticket,text:'test',id:randomUUID()}
  const original=threads.shift()
  original.title='renamed'
  threads.unshift({...original,id:'new'})
  threads.push(original)
  let rows=catalog.rows()
  assert.equal(rows.at(-1).number,first.number)
  assert.equal(rows.at(-1).title,'renamed')
  assert.notEqual(rows[0].number,first.number)
  await rpc('chat',rows[0])
  assert.equal((await rpc('send',{...message,number:rows[0].number})).receipt,'not-submitted')
  threads.pop()
  catalog.rows()
  assert.equal((await rpc('chat',first)).removed,true)
  threads.push(original)
  const restored=catalog.rows().at(-1)
  assert.notEqual(restored.number,first.number)
  assert.equal((await rpc('send',message)).receipt,'not-submitted')
  original.projectId='other'
  assert.notEqual(catalog.rows().at(-1).number,restored.number)
  assert.equal((await rpc('chat',restored)).removed,true)
})
test('directory mode preserves privacy, authorization, ticket expiry and cancellation',async()=>{
  let now=100000
  for(const mode of ['status','read','write']){
    const controller=new AbortController()
    const index=createDemoIndex()
    const c=createCatalog({index,demo:true,mode,names:false,signal:controller.signal,now:()=>now})
    const [item]=c.rows()
    assert.equal(item.project,'项目 1')
    assert.equal(item.title,'会话 1')
    await assert.rejects(c.handle('chat',item,()=>false))
    const chat=c.handle('chat',item,()=>true)
    if(mode==='status')await assert.rejects(chat)
    else{
      const info=await chat
      assert.equal(info.enabled,mode==='write')
      now+=60000
      const send=c.handle('send',{...info,id:randomUUID(),text:'expired'},()=>true)
      if(mode==='read')await assert.rejects(send)
      else assert.equal((await send).receipt,'not-submitted')
    }
    controller.abort()
    await assert.rejects(c.handle('chat',item,()=>true))
    assert.throws(()=>c.rows())
  }
})
test('legacy client rejected before consuming an all-project invitation',async t=>{
  const channel=await createChannel({...fixture(),notify:()=>{}})
  t.after(()=>channel.close())
  channel.invite(channel.local)
  const reply=await fetch(channel.local+'/pair',{method:'POST',headers:{
    'content-type':'application/octet-stream','x-desklink-client':'android-v1'},body:Buffer.alloc(60)})
  assert.equal(reply.status,426)
})
test('real local snapshot recovers missing workspaces, reads ungrouped records and invalidates stale pins',async t=>{
  const home=mkdtempSync(join(tmpdir(),'desklink-idx-'))
  const db=new DatabaseSync(join(home,'state_5.sqlite'))
  t.after(()=>{db.close();rmSync(home,{recursive:true,force:true})})
  db.exec('CREATE TABLE projects(id TEXT,name TEXT);CREATE TABLE project_roots(project_id TEXT,path TEXT);CREATE TABLE threads(id TEXT,title TEXT,cwd TEXT,project_id TEXT,originator TEXT,archived INTEGER,source TEXT,thread_source TEXT,attached_thread_parent_id TEXT,agent_path TEXT,rollout_path TEXT)')
  const project=randomUUID(),id=randomUUID(),turn=randomUUID(),cwd=join(home,'work')
  mkdirSync(join(home,'sessions'))
  const log=join(home,'sessions','rollout-'+id+'_'+randomUUID()+'.jsonl')
  const event=(type,props={})=>({type:'event_msg',payload:{type,turn_id:turn,thread_id:id,...props}})
  writeFileSync(log,[{type:'session_meta',payload:{id}},event('task_started'),
    event('item_completed',{item:{type:'UserMessage',content:[{type:'Text',text:'message'}]}}),
    event('task_complete')].map(x=>JSON.stringify(x)+'\n').join(''))
  db.prepare("INSERT INTO projects VALUES (?, 'empty')").run(project)
  db.prepare("INSERT INTO threads VALUES (?, 'title', ?, NULL,'Codex Desktop',0,'vscode','user',NULL,NULL,?)").run(id,cwd,log)
  assert.equal(createLocalIndex({home}).pinSelection([{threadId:id,projectId:null}]),null)
  const index=createLocalIndex({home,sidebar:true})
  const c=createCatalog({index,mode:'read'})
  const [lost,empty]=c.rows()
  assert.ok(lost.unavailable&&empty.empty)
  mkdirSync(cwd)
  const [item]=c.rows()
  assert.equal(item.project,'未分组')
  assert.equal(item.unavailable,false)
  assert.ok(!JSON.stringify(item).includes('work'))
  assert.equal((await c.handle('chat',item,()=>true)).messages[0].text,'message')
  db.prepare('UPDATE threads SET project_id=?').run(project)
  assert.equal((await c.handle('chat',item,()=>true)).removed,true)
  const [moved]=c.rows()
  assert.notEqual(moved.number,item.number)
  assert.equal(moved.project,'empty')
  db.exec('UPDATE threads SET archived=1')
  assert.equal((await c.handle('chat',moved,()=>true)).removed,true)
  assert.deepEqual(c.rows().map(row=>row.empty),[true])
})

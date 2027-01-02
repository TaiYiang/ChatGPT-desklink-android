import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {tmpdir} from 'node:os'
import {mkdtempSync,rmSync,writeFileSync,appendFileSync} from 'node:fs'
import {createLocalIndex} from '../src/local-index.mjs'
test('standalone panel follows sidebar title updates only for selected independent desktop chats',t=>{
  const home=mkdtempSync(join(tmpdir(),'dl-sidebar-'))
  const db=new DatabaseSync(join(home,'state_5.sqlite'))
  t.after(()=>{db.close();rmSync(home,{recursive:true,force:true})})
  db.exec("CREATE TABLE projects(id TEXT,name TEXT);CREATE TABLE project_roots(project_id TEXT,path TEXT);CREATE TABLE threads(id TEXT,title TEXT,cwd TEXT,project_id TEXT,originator TEXT,archived INTEGER,source TEXT,thread_source TEXT,attached_thread_parent_id TEXT,agent_path TEXT)")
  const projectId=randomUUID(),threadId=randomUUID()
  db.prepare("INSERT INTO projects VALUES (?, '原项目')").run(projectId)
  db.prepare("INSERT INTO project_roots VALUES (?,?)").run(projectId,home)
  const add=db.prepare("INSERT INTO threads VALUES (?, 'fallback', ?, NULL,'Codex Desktop',0,'vscode','agent_created_thread',?,NULL)")
  add.run(threadId,home,null)
  add.run(randomUUID(),home,threadId)
  const file=join(home,'session_index.jsonl')
  const row=title=>JSON.stringify({id:threadId,thread_name:title})+'\n'
  writeFileSync(file,row('侧栏名称'))
  const index=createLocalIndex({home,sidebar:true})
  assert.equal(createLocalIndex({home}).list().threads.length,0)
  const list=index.list().threads
  assert.equal(list.length,1)
  assert.equal(list[0].title,'侧栏名称')
  const pin=index.pinSelection([{threadId,projectId}])
  db.exec("UPDATE projects SET name='更名后的项目'")
  appendFileSync(file,row('更新后的标题'))
  assert.equal(pin.names()[0].title,'更新后的标题')
  assert.equal(pin.names()[0].projectName,'更名后的项目')
  db.exec("UPDATE threads SET thread_source='user'")
  assert.equal(pin.intact(),false)
})

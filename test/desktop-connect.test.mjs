import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, webcrypto } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { createChannel, projectLabels, isLanAddress, localV6 } from '../desktop-connect/channel.mjs'

const sample = [
  {projectId:'secret-a', projectName:'private a',title:'shared',threadId:'secret1'},
  {projectId:'secret-b', projectName:'private b',title:'shared',threadId:'secret2'},
  {projectId:'secret-a', projectName:'private a',title:'shared',threadId:'secret3'}
]
const load=bytes=>webcrypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt'])
test('Android LAN mode requires a specific assigned private interface and never binds wildcard',async()=>{
  const adapters={sample:['10.0.0.9','192.168.1.8','172.31.0.9','0.0.0.0','127.0.0.1','172.32.0.1','203.0.113.2'].map(address=>({address,internal:false}))}
  for(const ip of ['10.0.0.9','192.168.1.8','172.31.0.9'])assert.equal(isLanAddress(ip,adapters),true)
  for(const ip of ['192.168.1.7','0.0.0.0','127.0.0.1','172.32.0.1','203.0.113.2','::','localhost'])assert.equal(isLanAddress(ip,adapters),false)
  await assert.rejects(createChannel({lan:'0.0.0.0'}),/lan/)
})
test('LAN alternate address stays link-local on the same adapter, without a Windows scope in the invitation',()=>{
  const ip='192.168.1.8'
  const v6={address:'fe80::101:2:3:abcd',scopeid:14,internal:false}
  const wifi=[{address:ip,internal:false}]
  assert.equal(localV6(ip,{wifi,other:[v6]}),null)
  for(const item of [{...v6,internal:true},{...v6,scopeid:0},{...v6,address:'2001:db8::1'},
    {...v6,address:'::1'},{...v6,address:'fe80:1::1'},{...v6,address:'fd00::1'}]){
    assert.equal(localV6(ip,{wifi:[...wifi,item]}),null)
  }
  assert.deepEqual(localV6(ip,{wifi:[...wifi,v6]}),{bind:v6.address+'%14',id:'010100020003abcd'})
})
test('desktop defaults to real labels without a toggle or any APK download listener',async()=>{
  const {readFileSync}=await import('node:fs')
  const source=file=>readFileSync(new URL('../desktop-connect/'+file,import.meta.url),'utf8')
  assert.doesNotMatch(source('Window.xaml'),/Name="(?:Names|ProviderNote|Privacy|Offline)"/)
  assert.match(source('DeskLink.cs'),/all=true,names=true,provider=Provider/)
  assert.doesNotMatch(source('host.mjs'),/offline-update|serveAndroid|offerUpdate/)
  assert.doesNotMatch(readFileSync(new URL('../packaging/bundle.mjs',import.meta.url),'utf8'),/android\.apk/)
})
test('a mismatched browser origin is rejected even when the native client header is present',async t=>{
  const f=await fixture(t)
  const response=await fetch(f.origin+'/pair',{method:'POST',headers:{'Content-Type':'application/octet-stream',
      'Origin':'https://example.invalid','X-DeskLink-Client':'android-v1'},body:Buffer.alloc(0)})
  assert.equal(response.status,403)
  assert.equal(f.notices.length,0)
})
async function fixture(t,demo=false,persistent=false){
  const notices=[],reads=[]
  let intact=true,clock=1_800_000_000_000
  const pins={intact:()=>intact, async status(i){ reads.push(i);return ['started','completed','private result'][i] }}
  const catalog=persistent?{mode:'write',rows:()=>[{number:1,group:1,title:'A'}]}:null
  const channel=await createChannel({pins,catalog,conversations:catalog,labels:projectLabels(sample,false),hours:persistent?undefined:1,persistent,demo,notify:m=>notices.push(m),now:()=>clock})
  t.after(()=>channel.close())
  const origin=channel.local
  const qr=channel.invite(origin)
  const first=await load(Buffer.from(qr.url.split('#')[1],'base64url'))
  const raw=randomBytes(32)
  const phone=await load(raw)
  let sequence=0n
  const send=(path,body)=>fetch(origin+'/'+path,{method:'POST',headers:{Origin:origin,...(persistent?{'X-Desklink-Client':'android-v3'}:{}),'Content-Type':'application/octet-stream'},body})
  async function request(path){
    const pairing=path==='pair'
    const iv=randomBytes(12)
    const counter=Buffer.alloc(persistent?8:0)
    if(persistent)counter.writeBigUInt64BE(++sequence)
    const data=await webcrypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:Buffer.from((persistent?'v3:':'')+path)},
      pairing?first:phone,pairing?raw:counter)
    const body=Buffer.concat([iv,Buffer.from(data)])
    const response=await send(path,body)
    assert.equal(response.status,200)
    const bytes=Buffer.from(await response.arrayBuffer())
    assert(!bytes.includes('phase'))
    const value=await webcrypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12),additionalData:body},phone,bytes.subarray(12))
    return {value:JSON.parse(Buffer.from(value).toString()),body}
  }
  return {channel,pins,notices,reads,request,send,origin,advance(ms){clock+=ms},revoke(){intact=false}}
}
test('desktop sharing projects use stable local numbers, titles need opt-in',()=>{
  const hidden=projectLabels(sample,false)
  assert.deepEqual(hidden.map(r=>r.group),[1,2,1])
  assert.doesNotMatch(JSON.stringify(hidden),/secret|private|shared/)
  const visible=projectLabels(sample,true)
  assert.deepEqual(visible.map(r=>r.title),['shared','shared','shared'])
  assert(!JSON.stringify(visible).includes('secret'))
})
test('phone sees no records before desktop confirmation, then only encrypted selected records',async t=>{
  const f=await fixture(t)
  assert.equal((await fetch(f.origin)).status,200)
  const join=await f.request('pair')
  assert.equal(join.value.phase,'pending')
  assert.equal((await f.send('pair',join.body)).status,403)
  assert.equal(f.channel.approve('000000'),false)
  assert.deepEqual((await f.request('state')).value,join.value)
  assert.deepEqual(f.reads,[])
  assert(f.channel.approve(join.value.match))
  const result=await f.request('state')
  assert.deepEqual(result.value.rows.map(r=>r.event),['started','completed','unknown'])
  assert.doesNotMatch(JSON.stringify(result.value),/private|secret|shared/)
  assert.equal((await f.send('state',result.body)).status,403)
  await f.request('state')
  assert.deepEqual(f.reads,[0,1,2])
  f.advance(8000)
  await f.request('state')
  assert.equal(f.reads.length,6)
  f.channel.close()
  await assert.rejects(fetch(f.origin))
})
test('stale view or approval is refused after expiration',async t=>{
  const f=await fixture(t)
  const joined=await f.request('pair')
  f.advance(121000)
  assert.equal(f.channel.approve(joined.value.match),false)
  assert.equal(f.notices.at(-1).reason,'expired')
})
test('selection lost while reading the first record cancels the entire mobile response',async t=>{
  const f=await fixture(t)
  f.channel.approve((await f.request('pair')).value.match)
  let count=0
  f.pins.status=async()=>{count++;f.revoke();return 'completed'}
  await assert.rejects(f.request('state'))
  assert.equal(count,1)
  assert.equal(f.notices.at(-1).reason,'changed')
})
test('active mobile reader ends at the selected time even if a snapshot was cached',async t=>{
  const f=await fixture(t)
  f.channel.approve((await f.request('pair')).value.match)
  f.advance(3599000)
  await f.request('state')
  f.advance(1000)
  await assert.rejects(f.request('state'))
  assert.equal(f.notices.at(-1).reason,'expired')
})
test('invitations only use the local listener or the configured relay room',async t=>{
  const room='https://relay.example.org/d/'+'x'.repeat(32)
  for(const relay of [null,room]){
    const channel=await createChannel({pins:{intact:()=>true},labels:projectLabels(sample,false),hours:1,notify:()=>{},relay})
    t.after(()=>channel.close())
    for(const other of ['https://example.app.lhr.life','https://a.trycloudflare.com',room+'x',relay?channel.local:room]){
      assert.throws(()=>channel.invite(other),/origin/)
    }
    assert.ok(channel.invite(relay||channel.local).url.startsWith((relay?'desklink+'+room:channel.local)+'/#'))
  }
})
test('demo expires sixty seconds after approval even with the standard duration selected',async t=>{
  const f=await fixture(t,true)
  const joined=await f.request('pair')
  f.advance(6000)
  assert.equal(f.channel.approve(joined.value.match),true)
  const {value}=await f.request('state')
  assert.equal(value.demo,true)
  assert.equal(value.deadline-value.checked,60000)
  f.advance(60000)
  await assert.rejects(f.request('state'))
  assert.equal(f.notices.at(-1).reason,'expired')
})
test('unused QR expires after three minutes with zero reads',async t=>{
  const f=await fixture(t)
  f.advance(180000)
  await assert.rejects(f.request('pair'))
  assert.equal(f.notices.at(-1).reason,'expired')
  assert.deepEqual(f.reads,[])
})
test('production host rejects the retired demo switch before reading local projects',{timeout:8000},async()=>{
  const host=fileURLToPath(new URL('../desktop-connect/host.mjs',import.meta.url))
  const child=spawn(process.execPath,[host,'--demo'],{windowsHide:true,stdio:['ignore','pipe','ignore']})
  let output=''
  child.stdout.on('data',s=>output+=s)
  assert.equal((await once(child,'exit'))[0],2)
  assert.equal(output,'')
})
test('persistent write access survives idle days, rejects replay and closes from the phone',async t=>{
  const f=await fixture(t,false,true)
  const join=await f.request('pair')
  assert.equal(join.value.phase,'pending')
  assert(f.channel.approve(join.value.match))
  const first=await f.request('state')
  assert.equal(first.value.deadline,0)
  assert.equal(first.value.mode,'write')
  f.advance(90*86400000)
  const next=await f.request('state')
  assert.equal(next.value.phase,'active')
  assert.equal(next.value.deadline,0)
  assert.equal((await f.send('state',first.body)).status,403)
  assert.equal((await f.send('disconnect',next.body)).status,403)
  assert.equal((await f.send('disconnect',Buffer.alloc(36))).status,403)
  assert.equal((await f.request('disconnect')).value.phase,'closed')
  assert.equal(f.notices.at(-1).reason,'phone')
  await assert.rejects(f.request('state'))
})
test('desktop stops immediately and only returns the authenticated closure to a polling phone',async t=>{
  const f=await fixture(t,false,true)
  f.channel.approve((await f.request('pair')).value.match)
  await f.request('state')
  f.channel.revoke()
  assert.equal(f.notices.at(-1).phase,'closing')
  assert.deepEqual((await f.request('state')).value,{phase:'closed'})
  assert.equal(f.notices.at(-1).reason,'stopped')
  await assert.rejects(f.request('state'))
})
test('pending phone may cancel without desktop approval and cannot later be approved',async t=>{
  const f=await fixture(t,false,true)
  const join=await f.request('pair')
  assert.equal((await f.request('disconnect')).value.phase,'closed')
  assert.equal(f.channel.approve(join.value.match),false)
})
test('persistent pairings still limit QR and confirmation time',async t=>{
  const f=await fixture(t,false,true)
  f.advance(180000)
  await assert.rejects(f.request('pair'))
  assert.equal(f.notices.at(-1).reason,'expired')
  const g=await fixture(t,false,true)
  const pending=await g.request('pair')
  g.advance(120000)
  assert.equal(g.channel.approve(pending.value.match),false)
  assert.equal(g.notices.at(-1).reason,'expired')
})
test('persistent access requires the all-project write protocol and cannot replace a legacy time limit',async()=>{
  const opts={persistent:true,labels:[],pins:{intact:()=>true},notify(){}}
  for(const mode of ['read','status'])await assert.rejects(createChannel({...opts,catalog:{mode}}),/selection/)
  await assert.rejects(createChannel({...opts,hours:1,catalog:{mode:'write'}}),/selection/)
})

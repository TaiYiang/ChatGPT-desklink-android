'use strict'
const $ = id => document.getElementById(id)
const main = document.querySelector('main')
const encoder = new TextEncoder()
const invitation = location.hash.slice(1)
history.replaceState(null, '', '/')
const from64 = s => Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')), c=>c.charCodeAt(0))
const importKey = bytes => crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt','decrypt'])
let key, timer, busy=false, snapshot, filter='全部', expiresAt=0, staleTimer
const collapsed = new Set()
const names = {recent:'刚有进展',started:'未见结束',completed:'已完成',failed:'失败',aborted:'已中止',unknown:'未知'}
const time = n => new Date(n).toLocaleTimeString('zh-CN',{hour12:false})
function el(tag,text,cls) {
  const node=document.createElement(tag)
  if (text) node.textContent=text
  if (cls) node.className=cls
  return node
}
function render(){
  if(!snapshot)return
  const term=$('search').value.trim().toLowerCase()
  const pool=snapshot.rows.filter(r=>(r.project+' '+r.title).toLowerCase().includes(term))
  const filters={'全部':()=>true, '未见结束':r=>['started','recent'].includes(r.event), '异常':r=>['aborted','failed'].includes(r.event)}
  $('filters').replaceChildren()
  for(const [name,test] of Object.entries(filters)){
    const btn=el('button',name+' '+pool.filter(test).length)
    btn.setAttribute('aria-pressed',String(name===filter))
    btn.onclick=()=>{filter=name;collapsed.clear();render()}
    $('filters').append(btn)
  }
  const visible=pool.filter(filters[filter])
  $('list').replaceChildren()
  if(!visible.length)$('list').append(el('p','没有符合条件的会话。'))
  for(const group of new Set(visible.map(row=>row.group))){
    const rows=visible.filter(row=>row.group===group)
    const block=el('details'),heading=el('summary'),body=el('section')
    block.open=!collapsed.has(group)
    block.ontoggle=()=>{if(block.isConnected)block.open?collapsed.delete(group):collapsed.add(group)}
    heading.append(el('b',rows[0].project),el('small',String(rows.length)))
    for(const r of rows){
      const row=el('article'),title=el('b',r.title)
      title.prepend(el('small','P'+r.group+'  /  C'+r.number))
      row.append(title,el('em',names[r.event]||'未知',r.event))
      body.append(row)
    }
    block.append(heading,body);$('list').append(block)
  }
  $('end').textContent='本次查看权限到 '+new Date(snapshot.deadline).toLocaleString('zh-CN',{hour12:false})
}
function clearView(message,forget=false){
  clearTimeout(staleTimer)
  $('link').textContent=message;$('link').dataset.ok='no'
  main.hidden=true;$('match').hidden=true;$('match').textContent=''
  snapshot=null;$('list').replaceChildren();$('end').textContent=''
  if(forget){
    key=null;clearTimeout(timer);$('search').value='';$('retry').hidden=true
    try{sessionStorage.removeItem('phone')}catch{}
  }
}
async function exchange(path,sender,bytes){
  const nonce=crypto.getRandomValues(new Uint8Array(12))
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:encoder.encode(path)},sender,bytes)
  const request=new Uint8Array(12+encrypted.byteLength)
  request.set(nonce);request.set(new Uint8Array(encrypted),12)
  const controller=new AbortController()
  const stop=setTimeout(()=>controller.abort(),12000)
  try {
    const result=await fetch('/'+path,{method:'POST',body:request,headers:{'Content-Type':'application/octet-stream'},
      credentials:'omit',redirect:'error',cache:'no-store',signal:controller.signal})
    if(!result.ok)throw Error('offline')
    const data=new Uint8Array(await result.arrayBuffer())
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:data.slice(0,12),additionalData:request},key,data.slice(12))
    return JSON.parse(new TextDecoder().decode(plain))
  }finally{clearTimeout(stop)}
}
async function poll(){
  if(!key||busy)return
  clearTimeout(timer)
  if(expiresAt && Date.now()>=expiresAt)return clearView('本次连接已到期，请在电脑上重新配对。',true)
  busy=true
  $('retry').hidden=true
  let delay=8000
  try{
    const result=await exchange('state',key,new Uint8Array())
    if(result.phase==='pending'){
      $('link').textContent='请核对电脑上的数字。两边一致时，在电脑上点击「允许连接」。'
      $('match').textContent=result.match;$('match').hidden=false;delay=2000
    }else if(result.phase==='active'){
      expiresAt=result.deadline
      if(Date.now()>=expiresAt)return clearView('本次连接已到期。',true)
      $('mode').textContent=result.demo?'示例 · 只读':'只读'
      $('link').textContent='已连接工作电脑 · 最近检查 '+time(result.checked)
      $('link').dataset.ok='yes';$('match').hidden=true
      const changed=JSON.stringify(snapshot?.rows)!==JSON.stringify(result.rows)
      snapshot=result;main.hidden=false
      if(changed)render()
      clearTimeout(staleTimer)
      staleTimer=setTimeout(()=>clearView('未收到更新，等待重新连接…'),Math.min(22000,expiresAt-Date.now()))
    }
  }catch{
    clearView('工作电脑暂时无法连接。请检查网络和电脑上的连接窗口。')
    $('retry').hidden=false
  }finally{
    busy=false
    if(key)timer=setTimeout(poll,delay)
  }
}
async function start(){
  if(!window.isSecureContext || !crypto.subtle)throw Error('secure context')
  if(/^[a-zA-Z0-9_-]{43}$/.test(invitation)){
    const raw=crypto.getRandomValues(new Uint8Array(32))
    key=await importKey(raw)
    sessionStorage.setItem('phone',btoa(String.fromCharCode(...raw)))
    try{await exchange('pair',await importKey(from64(invitation)),raw)}
    catch{clearView('二维码已失效或连接中断，请在电脑上停止后重新开启。',true);return}
  }else{
    const stored=sessionStorage.getItem('phone')
    if(!stored)return clearView('请用手机相机扫描「ChatGPT多端互联」窗口中的二维码。')
    key=await importKey(from64(stored))
  }
  await poll()
}
$('search').oninput=()=>{collapsed.clear();render()}
$('retry').onclick=poll
document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll()})
window.addEventListener('pagehide',()=>clearView('正在重新连接…'))
window.addEventListener('pageshow',e=>{if(e.persisted)poll()})
start().catch(()=>clearView('请使用支持安全连接和标签页存储的系统浏览器扫码。',true))

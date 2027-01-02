import { createServer } from 'node:http'
import { createCipheriv, createDecipheriv, randomBytes, randomInt } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { isIPv4, isIPv6 } from 'node:net'
import { splitRows } from './catalog.mjs'

const page = readFileSync(new URL('./phone.html', import.meta.url))
const script = readFileSync(new URL('./phone.js', import.meta.url))
export const releaseVersion=readFileSync(new URL('./release-tag.txt',import.meta.url),'utf8').trim().slice(1)
const events = new Set(['recent', 'started', 'completed', 'failed', 'aborted'])
const headers = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'geolocation=(),camera=(),microphone=()'
}

// Wire format: a 96-bit nonce, ciphertext and a 128-bit GCM tag.
// A reply is authenticated against its specific request, including its nonce.
function decrypt(key, message, purpose) {
  const box = createDecipheriv('aes-256-gcm', key, message.subarray(0, 12), { authTagLength: 16 })
  box.setAAD(Buffer.from(purpose))
  box.setAuthTag(message.subarray(-16))
  return Buffer.concat([box.update(message.subarray(12, -16)), box.final()])
}
function encrypt(key, body, request) {
  const nonce = randomBytes(12)
  const box = createCipheriv('aes-256-gcm', key, nonce)
  box.setAAD(request)
  return Buffer.concat([nonce, box.update(JSON.stringify(body), 'utf8'), box.final(), box.getAuthTag()])
}

export function projectLabels(targets, showNames) {
  const numbers = new Map()
  return targets.map((t, i) => {
    if (!numbers.has(t.projectId)) numbers.set(t.projectId, numbers.size + 1)
    const group = numbers.get(t.projectId)
    return { group, number: i + 1, project: showNames ? t.projectName : '项目 ' + group,
      title: showNames ? t.title : '会话 ' + (i + 1) }
  })
}

// There is no administrative HTTP endpoint. Only the parent desktop process
// can approve a pairing or change the selection, through its private pipe.
export function isLanAddress(ip, interfaces=networkInterfaces()) {
  return typeof ip==='string' && isIPv4(ip) &&
    /^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.)/.test(ip) &&
    Object.values(interfaces).flat().some(item=>item && !item.internal && item.address===ip)
}

// Restrict IPv6 to fe80::/64 on the very same adapter as the selected
// private IPv4. The scope index belongs to Windows and never goes in the QR.
export function localV6(ip, interfaces=networkInterfaces()){
  if(!isLanAddress(ip,interfaces))return null
  const matches=Object.values(interfaces).filter(list=>list?.some(i=>!i.internal&&i.address===ip))
  if(matches.length!==1)return null
  for(const item of matches[0]){
    const address=item.address.split('%')[0]
    if(item.internal||!Number.isInteger(item.scopeid)||item.scopeid<=0||!isIPv6(address))continue
    const [prefix,suffix]=address.toLowerCase().split('::')
    if(prefix!=='fe80'||!suffix||suffix.split(':').length>4)continue
    const id=suffix.split(':').map(word=>word.padStart(4,'0')).join('').padStart(16,'0')
    if(!/^[0-9a-f]{16}$/.test(id)||id==='0000000000000000')continue
    return {bind:address+'%'+item.scopeid,id}
  }
  return null
}

export async function createChannel({ pins, labels, hours, persistent = false, notify, now = Date.now, demo = false, lan = null, conversations, relay = null, catalog = null }) {
  if(lan!==null&&!isLanAddress(lan))throw Error('lan')
  if ((persistent ? hours!==undefined || !catalog || catalog.mode!=='write' : ![1, 4, 8, 24].includes(hours)) || (!catalog && (!labels.length || labels.length > 20)) || !pins.intact()) {
    throw Error('selection')
  }
  let pages=[]
  const chat = conversations && conversations.mode!=='status'
  const invite = randomBytes(32)
  let phone, match, origin, deadline = now() + 60_000, phase = 'opening'
  let cached, loading, lastSeen, budget = 400, resetAt = now() + 10_000
  const logCache = new Map()
  // New Android pairings authenticate a strictly increasing sequence inside
  // every encrypted request. Only one integer survives between polls.
  let sequence=0n, closingTimer, closeReason, reached=false
  const used = persistent ? null : new Set()
  const check = () => {
    if (phase === 'closed' || phase === 'closing') return false
    if (deadline!==0 && now() >= deadline) { close('expired'); return false }
    try { if (pins.intact()) return true } catch {}
    close('changed')
    return false
  }
  async function snapshot() {
    if (cached && now() >= cached.checked && now() - cached.checked < 850) return cached
    if (loading) return loading
    loading = (async () => {
      if(catalog){
        const all=catalog.rows()
        pages=splitRows(all)
        cached={phase,...pages[0],checked:now(),deadline,demo,mode:catalog.mode,all:true,
          uploads:persistent&&catalog.mode==='write',hostVersion:releaseVersion}
        return cached
      }
      const rows = []
      const names=conversations?.names()
      for (const [i, label] of labels.entries()) {
        if (!check() || phase !== 'active') throw Error('closed')
        const status=conversations?await conversations.status(i):{event:await pins.status(i,logCache)}
        const { group, number } = label
        const title=names?.[i]?.title??label.title,project=names?.[i]?.projectName??label.project
        rows.push({ group, number, project, title, event:events.has(status.event)?status.event:'unknown',
          at:status.at,delivery:status.delivery })
      }
      if (!check() || phase !== 'active') throw Error('closed')
      cached = { phase, rows, checked: now(), deadline, demo, mode:conversations?.mode||'status' }
      return cached
    })()
    try { return await loading } finally { loading = null }
  }
  async function request(req, res) {
    const send = (code, body = '', type = 'text/plain') => {
      if (res.destroyed) return
      // A LAN reply has exactly one bounded frame. Phones need not wait for
      // an idle keep-alive connection to close or consume a chunk trailer.
      const framing=lan?{'Content-Length':Buffer.byteLength(body),Connection:'close'}:{}
      res.writeHead(code, { ...headers, ...framing, 'Content-Type': type }).end(body)
    }
    if (!origin || phase === 'closed') return send(404)
    if(lan && req.method==='GET' && req.url==='/healthz' && req.headers.host===local.slice(7) &&
       !req.headers.authorization && !req.headers.origin && phase==='invited'){
      if(!reached){
        reached=true
        notify({phase:'reachable'})
      }
      return send(200,'desklink-ok\n')
    }
    if((catalog||chat||relay)&&req.method!=='POST')return send(404)
    if(lan && (req.headers.host!==local.slice(7) || req.method!=='POST'))return send(404)
    if (req.method === 'GET' && req.url === '/') return send(200, page, 'text/html; charset=utf-8')
    if (req.method === 'GET' && req.url === '/phone.js') return send(200, script, 'text/javascript; charset=utf-8')
    const extra=(catalog&&req.url==='/page') || chat && ['/chat','/send'].includes(req.url)
    const disconnect=persistent && req.url==='/disconnect'
    if (req.method !== 'POST' || (!disconnect&&!extra&&!['/pair', '/state'].includes(req.url))) return send(404)
    if (catalog && req.headers['x-desklink-client']!==(persistent?'android-v3':'android-v2'))return send(426)
    const android=['android-v1','android-v2','android-v3'].includes(req.headers['x-desklink-client'])
    if ((chat||relay) && !android)return send(403)
    // Some Java URL connections reserve the Origin header. A native client
    // still needs the QR secret and desktop approval. Never override an Origin.
    const native=req.headers.origin===undefined && android
    if ((!native && req.headers.origin !== origin) || req.headers['content-type'] !== 'application/octet-stream') return send(403)
    if (now() >= resetAt) { budget = 400; resetAt = now() + 10_000 }
    if (--budget < 0) return send(429)
    const size = persistent && req.url==='/send' ? 262144 : extra ? 16384 : req.url === '/pair' ? 60 : persistent ? 36 : 28
    const parts = []
    let bytes = 0
    for await (const chunk of req) {
      bytes += chunk.length
      if (bytes > size) return send(400)
      parts.push(chunk)
    }
    if (extra ? bytes<=28 : bytes !== size) return send(400)
    const body = Buffer.concat(parts)
    let payload
    if (req.url === '/pair') {
      if (phase !== 'invited') return send(403)
      const candidate = decrypt(invite, body, persistent?'v3:pair':'pair')
      if (!check()) return send(410)
      invite.fill(0)
      phone = candidate
      match = String(randomInt(100000, 1000000))
      phase = 'pending'
      deadline = now() + 120_000
      notify({ phase, match, deadline })
      payload = { phase, match }
    } else {
      if (!phone || !['pending','active','closing'].includes(phase)) return send(403)
      let data=decrypt(phone, body, (persistent?'v3:':'')+req.url.slice(1))
      if(persistent){
        if(data.length<8)return send(400)
        const next=data.readBigUInt64BE()
        if(next<=sequence)return send(403)
        sequence=next
        data=data.subarray(8)
        if(disconnect || phase==='closing'){
          revoke('phone')
          // Revoke first, then allow the encrypted acknowledgement to reach
          // the phone before tearing down the listener or relay.
          if(relay)res.setHeader('X-DeskLink-Closed','1')
          else res.once('finish',delivered)
          return send(200,encrypt(phone,{phase:'closed'},body),'application/octet-stream')
        }
      }else{
        const requestId=body.subarray(0,12).toString('base64')
        if(used.has(requestId)||used.size>220_000)return send(403)
        used.add(requestId)
      }
      if (!check()) return send(410)
      if(extra){
        if(phase!=='active')return send(403)
        const input=JSON.parse(data.toString('utf8'))
        if(req.url==='/page'){
          if(!Number.isSafeInteger(input.page)||input.page<1||!pages[input.page]||input.batch!==pages[input.page].batch)return send(409)
          payload=pages[input.page]
        }else payload=await conversations.handle(req.url.slice(1),input,()=>check()&&phase==='active')
        if(!check() || phase!=='active')return send(410)
        if(req.url!=='/page')cached=null
        lastSeen=now()
        notify({phase,deadline,lastSeen})
      } else if (phase === 'pending') payload = { phase, match }
      else {
        try { payload = await snapshot() }
        catch (error) { if(catalog && error.message==='index')return send(503);throw error }
        if (!check() || phase !== 'active') return send(410)
        lastSeen = now()
        if(catalog)notify({phase,deadline,lastSeen})
        else notify({ phase, deadline, lastSeen, events: payload.rows.map(row => row.event), labels:payload.rows.map(({project,title})=>({project,title})) })
      }
    }
    send(200, encrypt(phone, payload, body), 'application/octet-stream')
  }
  let accepted=false
  function listener(){
    const server = createServer({ maxHeaderSize: 8192, requestTimeout: 8000, headersTimeout: 5000 },
    (req, res) => request(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(403, headers)
      res.end()
    }))
    server.maxConnections = 32
    if(lan)server.on('connection',()=>{
      if(phase==='invited'&&!accepted){
        accepted=true
        notify({phase:'contact'})
      }
    })
    server.setTimeout(10_000, socket => socket.destroy())
    return server
  }
  const server=listener()
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, lan || '127.0.0.1', resolve)
  })
  const local = 'http://' + (lan || '127.0.0.1') + ':' + server.address().port
  let secondary=null, suffix=''
  if(lan&&persistent){
    const v6=localV6(lan)
    if(v6){
      secondary=listener()
      try{
        await new Promise((resolve,reject)=>{
          secondary.once('error',reject)
          secondary.listen({host:v6.bind,ipv6Only:true,port:server.address().port},resolve)
        })
        suffix='/v6/'+v6.id
      }catch{secondary.close();secondary=null}
    }
  }
  const timer = setInterval(check, 2500)
  function revoke(reason='stopped'){
    if(phase==='closing'||phase==='closed')return
    if(!persistent||!phone)return close(reason)
    phase='closing'
    closeReason=reason
    cached=null
    pages=[]
    clearInterval(timer)
    closingTimer=setTimeout(delivered,5000)
    notify({phase,reason})
  }
  function delivered(){
    if(phase==='closing')close(closeReason)
  }
  function close(reason = 'stopped') {
    if (phase === 'closed') return
    phase = 'closed'
    clearInterval(timer)
    clearTimeout(closingTimer)
    server.close()
    server.closeAllConnections()
    secondary?.close()
    secondary?.closeAllConnections()
    invite.fill(0)
    phone?.fill(0)
    cached = null
    pages=[]
    logCache.clear()
    used?.clear()
    notify({ phase, reason })
  }
  return {
    local, close, revoke, delivered,
    invite(url) {
      if (phase !== 'opening' || !check() ||
          url !== (relay || local)) throw Error('origin')
      origin = url
      deadline = now() + 180_000
      phase = 'invited'
      const endpoint=lan ? 'desklink://' + origin.slice(7) + suffix : (catalog||relay||chat)&&origin.startsWith('https:')?'desklink+'+origin:origin
      return { url: endpoint + '/#' + invite.toString('base64url'), deadline }
    },
    approve(code) {
      if (phase !== 'pending' || match !== code || !check()) return false
      phase = 'active'
      match = undefined
      deadline = persistent ? 0 : now() + (demo ? 60_000 : hours * 3600000)
      notify({ phase, deadline })
      return true
    }
  }
}

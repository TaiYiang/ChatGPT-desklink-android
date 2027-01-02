// Keep bearer keys off Pages. Desktop requests carry single-use signed proofs.
export default {
  async fetch(request,env) {
    const url=new URL(request.url)
    // Only allow the public release artifacts. Ignore cookies and credentials.
    const asset=/^\/android\/(latest\.txt|(?:DeskLink-Android-\d+\.\d+\.\d+\.apk|SHA256SUMS-\d+\.\d+\.\d+\.txt))$/.exec(url.pathname)
    if(asset&&!url.search&&!request.headers.has('authorization')&&['GET','HEAD'].includes(request.method)){
      const res=await env.ASSETS.fetch(new Request(url.href,{method:request.method}))
      if(res.status!==200)return new Response(null,{status:404})
      const h=new Headers(res.headers)
      h.set('Cache-Control','no-store')
      h.set('X-Content-Type-Options','nosniff')
      if(asset[1].endsWith('.apk')){
        h.set('Content-Type','application/vnd.android.package-archive')
        h.set('Content-Disposition','attachment; filename="'+asset[1]+'"')
      }else h.set('Content-Type','text/plain; charset=utf-8')
      return new Response(res.body,{headers:h})
    }
    const health=request.method==='GET'&&url.pathname==='/healthz'
    const phone=request.method==='POST'&&/^\/d\/[A-Za-z0-9_-]{32}\/(pair|state|page|chat|send|disconnect)$/.test(url.pathname)
    const pc=request.method==='POST'&&/^\/pc\/d\/[A-Za-z0-9_-]{32}\/(open|wait|reply|close)$/.test(url.pathname)
    if(url.search||request.headers.has('authorization')||(!health&&!phone&&!pc))
      return new Response(null,{status:404})
    const headers=new Headers()
    if(pc){
      const proof=request.headers.get('x-desklink-proof')||''
      if(!/^\d{13}\.[0-9a-f]{32}\.[0-9a-f]{64}$/.test(proof))return new Response(null,{status:403})
      headers.set('x-desklink-proof',proof)
    }
    if(phone){
      for(const name of ['content-type','x-desklink-client']){
        const value=request.headers.get(name)
        if(value)headers.set(name,value)
      }
    }
    return env.RELAY.fetch(new Request('https://relay.internal'+(pc?url.pathname.slice(3):url.pathname),{
      method:request.method,headers,body:request.body,duplex:'half',redirect:'manual'
    }))
  }
}

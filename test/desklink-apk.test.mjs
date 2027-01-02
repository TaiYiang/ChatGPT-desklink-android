import test from 'node:test'
import assert from 'node:assert/strict'
import gateway from '../cloudflare/pages/public/_worker.js'
test('public APK is a named file and no cookies pass to static assets',async()=>{
  const url='https://desklink-taiyiang.pages.dev/android/DeskLink-Android-0.6.1.apk'
  const env={ASSETS:{fetch(req){
    assert.equal(req.headers.get('cookie'),null)
    return new Response('apk',{status:200})
  }}}
  const r=await gateway.fetch(new Request(url,{headers:{cookie:'ignored'}}),env)
  assert.equal(r.status,200)
  assert.equal(r.headers.get('content-type'),'application/vnd.android.package-archive')
  assert.equal(r.headers.get('content-disposition'),'attachment; filename="DeskLink-Android-0.6.1.apk"')
  assert.equal(await r.text(),'apk')
  for(const req of [new Request(url+'?a=1'),new Request(url,{method:'POST'}),new Request(url,{headers:{authorization:'invalid'}}),
     new Request(url.replace('DeskLink-Android-0.6.1.apk','other.apk'))]){
    assert.equal((await gateway.fetch(req,{})).status,404)
  }
})

import {fixture} from './fixture.mjs'
import {createChannel} from '../../desktop-connect/channel.mjs'
import {createInterface} from 'node:readline'
import {spawn,execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'

import {linkRelay,relayAddress} from '../../desktop-connect/relay.mjs'
import {readFileSync} from 'node:fs'
const address=process.argv[2],dex=process.argv[3]
const remote=/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(address)
const lan=remote?null:address
if((!remote&&!lan?.startsWith('192.168.'))||!dex)throw Error('Pass a local Wi-Fi address or a Workers URL and test dex path')
const relay=remote?relayAddress(address):null
const key=remote?readFileSync(0,'utf8').trim():null
const controller=new AbortController()
const adb=join(process.env.ANDROID_HOME,'platform-tools','adb.exe')
const file='/data/local/tmp/desklink-check-'+randomUUID()+'.dex'
const usb=(...args)=>execFileSync(adb,['-d',...args],{windowsHide:true,timeout:15000,encoding:'utf8'})
let match,closed
const channel=await createChannel({...fixture(),lan,relay,notify:e=>{if(e.phase==='pending')match=e.match;if(e.phase==='closed')closed=e.reason}})
let child
const timer=setTimeout(()=>{channel.close();child?.kill()},remote?105000:45000)
try{
    if(remote)await linkRelay({origin:relay,key,local:channel.local,onDelivered:channel.delivered,persistent:true,signal:controller.signal,onLost:()=>channel.close()})
    usb('push',dex,file)
    usb('shell','chmod','444',file)
    child=spawn(adb,['-d','shell','-T','CLASSPATH='+file,'app_process','/','app.desklink.mobile.Handset'],
      {windowsHide:true,stdio:['pipe','pipe','pipe']})
    const done=once(child,'exit')
    const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
    async function read(){
        const v=(await lines.next()).value
        if(!v||v.startsWith('FAILED'))throw Error(v?.match(/^FAILED [a-z]+ [a-zA-Z0-9_/]+$/)?.[0]||'test runner ended')
        return v
    }
    child.stdin.write(channel.invite(relay||channel.local).url+'\n')
    const code=await read()
    if(!match||match!==code||!channel.approve(code))throw Error('match')
    child.stdin.write('approved\n')
    if(await read()!=='read')throw Error('read')
    for(let n=0;remote&&!closed&&n<60;n++)await new Promise(r=>setTimeout(r,50))
    if(closed!=='phone')throw Error('phone did not revoke')
    controller.abort()
    if(remote)await new Promise(r=>setTimeout(r,900))
    child.stdin.end('closed\n')
    if(await read()!=='PASS'||(await done)[0]!==0)throw Error('stop')
    console.log(remote?'PASS Android HTTPS':'PASS Android Wi-Fi',' pair, challenge, approval, multi-page sync, state, demo messages, reply, completion sorting, model list, model switch, compact, rejoin, phone disconnect and revoke')
}finally{
    controller.abort()
    clearTimeout(timer)
    channel.close()
    if(child&&child.exitCode===null)child.kill()
    usb('shell','rm','-f',file)
}

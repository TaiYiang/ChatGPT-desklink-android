import QRCode from 'qrcode'
import {PNG} from 'pngjs'
const suffix='/#'+Buffer.alloc(32,71).toString('base64url')
for(const value of ['desklink://192.168.1.13:40000'+suffix,
  'desklink+https://desklink-taiyiang.pages.dev/d/'+'m'.repeat(32)+suffix,
  'desklink+https://desklink-relay.tai-yang.workers.dev/d/'+'p'.repeat(32)+suffix,
  'desklink://10.100.105.211:52637'+suffix,
  'desklink://192.168.0.100:51234/v6/fe23b0f290030012'+suffix]){
  const {data}=PNG.sync.read(await QRCode.toBuffer(value,{width:480,margin:4,errorCorrectionLevel:'M'}))
  for(const [size,x,y,rot,slant=0] of [[270,505,225,false],[340,480,201,true],[245,95,195,true],[215,530,215,false],[285,510,225,false,0.09]]){
    const frame=Buffer.alloc(1280*720,187)
    for(let i=0;i<size;i++)for(let j=0;j<size;j++){
      const px=Math.floor(i*480/size),py=Math.floor(j*480/size)
      const src=rot?py+480*(479-px):px+480*py
      frame[(j+y)*1280+i+x+Math.round(slant*j)]=(data[src*4]?194:39)+((i*17+j*11)%19)
    }
    console.log(value)
    console.log(frame.toString('base64'))
  }
}

import {createRequire} from 'node:module'
import {resolve,join} from 'node:path'
import {readFileSync as read,writeFileSync as write,copyFileSync as copy,existsSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
const pkg=resolve(process.argv[2]), work=resolve(process.argv[3])
const require=createRequire(import.meta.url)
const esbuild=require(pkg)
if(esbuild.version!=='0.28.2'||process.version!=='v25.6.1')throw Error('Check build tool version')
const phone=(await esbuild.transform(read('desktop-connect/phone.js','utf8'),{minify:true,format:'iife',target:'es2020'})).code
const html=read('desktop-connect/phone.html','utf8').replace(/>\s+</g,'><').trim()
const tag=read('desktop-connect/release-tag.txt','utf8').trim()
const bundle=await esbuild.build({
  entryPoints:['desktop-connect/host.mjs'],format:'cjs',platform:'node',target:'node25',bundle:true,minify:true,
  legalComments:'none',charset:'utf8',metafile:true,write:false,
  define:{'import.meta.url':'entryURL',DESKLINK_INSTALLED:'true'},
  banner:{js:'const entryURL=require("node:url").pathToFileURL(process.execPath).href;'},
  plugins:[{name:'install',setup(b){
    b.onResolve({filter:/^koffi$/},()=>({path:'koffi',namespace:'native'}))
    b.onLoad({filter:/.*/,namespace:'native'},()=>({contents:'import {createRequire} from "node:module"; export default createRequire(process.execPath)("./koffi.node")'}))
    b.onLoad({filter:/[\\/](channel|controls)\.mjs$/},({path})=>{
      const contents=read(path,'utf8')
       .replace("readFileSync(new URL('./phone.html', import.meta.url))",()=>JSON.stringify(html))
       .replace("readFileSync(new URL('./phone.js', import.meta.url))",()=>JSON.stringify(phone))
       .replace("readFileSync(new URL('./release-tag.txt',import.meta.url),'utf8').trim().slice(1)",JSON.stringify(tag.slice(1)))
      return {contents,loader:'js'}
    })
  }}]
})
const js=bundle.outputFiles[0].text
console.log('check',js.includes('DeskLink.Menu.exe'),js.match(/desktop-menu\.ps1|sourceMappingURL|[A-Za-z]:[\\/]+Users[\\/]+|release-tag\.txt|pair-dialog|\.dpapi|[a-fA-F0-9]{64}/g)?.map(x=>x.length===64?'hex':x))
if(!js.includes('DeskLink.Menu.exe')||/desktop-menu\.ps1|sourceMappingURL|[A-Za-z]:[\\/]+Users[\\/]+|release-tag\.txt|pair-dialog|\.dpapi|[a-fA-F0-9]{64}/.test(js))throw Error('Check host contents')
write(join(work,'host.cjs'),js)
write(join(work,'inputs.json'),JSON.stringify(bundle.metafile,null,2))
const libs=new Set(Object.keys(bundle.metafile.inputs).filter(x=>x.startsWith('node_modules/')).map(x=>x.split('/')[1]))
const nodeLicense=read('artifacts/pack-tools/NODE-LICENSE.txt')
if(createHash('sha256').update(nodeLicense).digest('hex')!=='d94dd7496d4de9cd130f1eb6e661e43422483663fd48cf3a450d244b9cda6fdc')throw Error('Node license')
let notices=read('LICENSE','utf8')+'\n\n'+nodeLicense.toString()
for(const name of [...libs,'koffi']){
 const dir=join('node_modules',name)
 const license=['license','LICENSE','LICENSE.md','LICENSE.txt'].map(x=>join(dir,x)).find(existsSync)
 if(!license)throw Error('License missing for '+name)
 notices+='\n\n'+name+' '+JSON.parse(read(join(dir,'package.json'))).version+'\n\n'+read(license,'utf8')
}
write(join(work,'stage','ThirdPartyNotices.txt'),notices)
copy('node_modules/@koromix/koffi-win32-x64/win32_x64/koffi.node',join(work,'stage','koffi.node'))
write(join(work,'sea.json'),JSON.stringify({main:'host.cjs',output:'stage/DeskLink.Host.exe',disableExperimentalSEAWarning:true,useCodeCache:true,execArgvExtension:'none'}))
execFileSync(process.execPath,['--build-sea=sea.json'],{cwd:work,stdio:'inherit'})
console.log('Bundled',js.length,'chars and licenses for Node, koffi,',...libs)

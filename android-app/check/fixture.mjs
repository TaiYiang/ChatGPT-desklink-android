import {createCatalog} from '../../desktop-connect/catalog.mjs'
import {createDemoIndex} from '../../desktop-connect/demo.mjs'

// Force a multi-page initial snapshot with mixed groups and an empty project.
export function fixture(){
    const index=createDemoIndex()
    const threads=index.list().threads
    for(let i=3;i<260;i++)threads.push({...threads[0],id:String(i),title:'目录'.repeat(55)})
    threads.push({id:'260',title:'尾页会话',projectId:null,event:'completed',projectAssociation:'unknown'})
    const projects=[{id:'empty',name:'空项目'}]
    index.list=()=>({available:true,threads,projects})
    const catalog=createCatalog({index,mode:'write',demo:true})
    const pins={intact:()=>true}
    // Warm the asynchronous status reader like the desktop overview.
    catalog.rows()
    return {pins,catalog,conversations:catalog,labels:[],persistent:true,demo:true}
}

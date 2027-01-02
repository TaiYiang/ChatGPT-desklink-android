import {createHash} from 'node:crypto'

// Only structured, non-secret choice requests can become interactive.
// Text pasted into a conversation never creates a request.
const kind='request_user_input_async'
export function questionEvent(row,state,thread){
  const p=row?.payload
  if(!p||row.type!=='response_item'||state.event!=='started'||!state.turn)return
  if(p.type==='function_call'&&p.name===kind){
    state.question=null
    if(!/^call_[A-Za-z0-9_-]{4,160}$/.test(p.call_id)||typeof p.arguments!=='string'||p.arguments.length>24000)return
    try{
      const questions=JSON.parse(p.arguments).questions
      if(!Array.isArray(questions)||!questions.length||questions.length>6)return
      const items=[]
      for(const q of questions){
        const valid=s=>typeof s==='string'&&s.trim()&&s.length<=1200&&!s.includes('\0')
        if(q.isSecret||q.is_secret||!valid(q.title)||!Array.isArray(q.options)||!q.options.length||
           q.options.length>12||!q.options.every(valid)||new Set(q.options.map(s=>s.trim())).size!==q.options.length)return
        items.push({title:q.title,options:q.options.slice()})
      }
      const key=createHash('sha256').update(JSON.stringify([thread,state.turn,p.call_id,items])).digest('hex')
      if(Buffer.byteLength(JSON.stringify(items))<=9500)state.question={key,call:p.call_id,items}
    }catch{}
  }else if(state.question&&p.type==='message'&&p.role==='user'&&Array.isArray(p.content)){
    for(const part of p.content){
      if(typeof part?.text!=='string')continue
      const match=/^\s*<send_user_message_question_reply>\s*([\s\S]+?)\s*<\/send_user_message_question_reply>\s*$/.exec(part.text)
      if(!match)continue
      try{
        for(const reply of JSON.parse(match[1])){
          const [tool,call,index]=JSON.parse(reply.questionItemId)
          if(tool===kind&&call===state.question.call&&Number.isInteger(index)&&state.question.items[index]){
            state.question=null
            return
          }
        }
      }catch{}
    }
  }else if(state.question&&p.type==='function_call_output'&&p.call_id===state.question.call){
    try{if(JSON.parse(p.output).accepted===false)state.question=null}catch{}
  }
}

export function checkedChoices(question,data){
  if(!question||question.key!==data?.question||!Array.isArray(data.choices)||data.choices.length!==question.items.length)return
  if(!question.items.every((q,i)=>Number.isSafeInteger(data.choices[i])&&data.choices[i]>=0&&data.choices[i]<q.options.length))return
  return question.items.map((q,i)=>({title:q.title,options:q.options,selected:data.choices[i]}))
}

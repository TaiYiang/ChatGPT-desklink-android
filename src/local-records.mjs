// 只读验证本机历史。历史中的开始事件不能证明桌面现在还在运行。
import { DatabaseSync } from 'node:sqlite'
import { createReadStream, realpathSync, statSync } from 'node:fs'
import { join, relative, isAbsolute, sep, basename } from 'node:path'
import { createInterface } from 'node:readline'
import { validId } from './desktop.mjs'

const unknown = reason => ({ state: 'unknown', reason })

// Codex can archive a parent without changing its side chats' own flags.
// Correlate with the outer threads row, even for a single pinned ID. UNION
// terminates cycles. A missing parent alone is not evidence of an archive.
export const noArchivedAncestor = `(threads.attached_thread_parent_id IS NULL OR NOT EXISTS (
  WITH RECURSIVE ancestors(id, parent, archived) AS (
    SELECT p.id, p.attached_thread_parent_id, p.archived
    FROM threads AS p WHERE p.id = threads.attached_thread_parent_id
    UNION
    SELECT p.id, p.attached_thread_parent_id, p.archived
    FROM threads AS p JOIN ancestors AS a ON p.id = a.parent
  )
  SELECT 1 FROM ancestors WHERE archived = 1
))`

// 只提取轮次边界，不返回聊天正文、工具记录、文件路径和用户输入。
export async function recordedTurns(lines, threadId) {
  if (!validId(threadId)) return unknown('invalid-id')
  let verified = false, last = null, completed = 0
  for await (const line of lines) {
    if (!line.trim()) continue
    let item
    try { item = JSON.parse(line) } catch { return unknown('partial-record') }
    const p = item?.payload
    if (!verified || item?.type === 'session_meta') {
      if (item?.type !== 'session_meta' || p?.id !== threadId) return unknown('wrong-log')
      verified = true
      continue
    }
    if (item?.type !== 'event_msg' || !p) continue
    if (!['task_started', 'task_complete', 'turn_aborted'].includes(p.type)) continue
    if (!validId(p.turn_id)) return unknown('missing-turn')
    if (p.type === 'task_started') {
      last = { turnId: p.turn_id, event: 'started' }
      continue
    }
    if (p.turn_id !== last?.turnId || last.event !== 'started') return unknown('turn-mismatch')
    last.event = p.type === 'turn_aborted' ? 'aborted' : p.error ? 'failed' : 'completed'
    if (last.event === 'completed') completed++
  }
  if (!verified || !last) return unknown('no-events')
  return { state: 'historical', last, completed }
}

// An idle desktop record may be compressed, or its absolute path may refer
// to an older home. Resolve only the indexed filename at its exact date.
function recordPath(home,indexed,panel){
  try{return realpathSync.native(indexed)}catch(e){
    if(!panel||!['ENOENT','ENOTDIR'].includes(e.code)||typeof indexed!=='string')throw e
    const parts=indexed.split(/[\\/]/)
    const tail=parts.slice(-5)
    const candidates=[indexed+'.zst']
    if(tail[0]==='sessions'&&/^\d{4}$/.test(tail[1])&&/^\d{2}$/.test(tail[2])&&
       /^\d{2}$/.test(tail[3])&&/^rollout-[a-z0-9_-]+\.jsonl$/i.test(tail[4])){
      const moved=join(home,...tail)
      candidates.push(moved,moved+'.zst')
    }
    for(const candidate of new Set(candidates)){
      try{return realpathSync.native(candidate)}catch{}
    }
    throw e
  }
}

// 当前版本的只读验证。只按已授权的单个会话查询，不扫描其他聊天。
export function locateLocalRecord(home, binding) {
  if (binding?.hostId !== 'local' || !validId(binding.threadId) ||
      (!binding.projectId && !(binding.ungrouped && binding.projectId===null && binding.pinnedAssociation==='unknown')) || !binding.workspace) return unknown('invalid-binding')
  try {
    const db = new DatabaseSync(join(home, 'state_5.sqlite'), { readOnly: true })
    let row
    try {
      const selectedOnly = binding.pinnedAssociation
        ? " AND source='vscode' AND thread_source=? AND agent_path IS NULL AND attached_thread_parent_id IS ?" : ''
      const checkParent = selectedOnly && binding.panel && binding.pinnedParent ? ' AND ' + noArchivedAncestor : ''
      row = db.prepare('SELECT cwd,project_id,originator,archived,rollout_path FROM threads WHERE id=?' + selectedOnly + checkParent)
        .get(binding.threadId, ...(selectedOnly ? [binding.pinnedSource==='agent_created_thread'?'agent_created_thread':'user', binding.panel&&validId(binding.pinnedParent)?binding.pinnedParent:null] : []))
    } finally { db.close() }
    const origin=binding.panel&&binding.pinnedOrigin==='codex_work_desktop'?'codex_work_desktop':'Codex Desktop'
    if (!row || row.originator !== origin || row.archived !== 0) return unknown('unavailable')
    if (['workspace-hint','sidebar'].includes(binding.pinnedAssociation) && row.project_id != null) return unknown('project-mismatch')
    if ((binding.requireProjectId || row.project_id != null) && row.project_id !== binding.projectId) {
      return unknown('project-mismatch')
    }
    const real = realpathSync.native
    if (relative(real(row.cwd), real(binding.workspace)) !== '') return unknown('workspace-mismatch')
    const file = recordPath(home,row.rollout_path,binding.panel===true)
    const path = relative(real(home), file)
    const compressed=binding.panel===true && file.endsWith('.jsonl.zst')
    const name = compressed ? basename(file,'.zst') : basename(file)
    const suffix = name.slice(-42, -6)
    const desktopVariant = binding.panel === true && validId(suffix) &&
      name.endsWith('-' + binding.threadId + '_' + suffix + '.jsonl')
    if (isAbsolute(path) || path.split(sep)[0] !== 'sessions' ||
        !(name.endsWith('-' + binding.threadId + '.jsonl') || desktopVariant)) return unknown('invalid-path')
    const info = statSync(file)
    if (!info.isFile() || !info.size) return unknown('unsupported-size')
    return { file, info, row, compressed }
  } catch { return unknown('read-unavailable') }
}

export async function inspectLocalThread(home, binding) {
  try {
    const located = locateLocalRecord(home, binding)
    if (!located.file) return located
    const { file, info, row } = located
    if (info.size > 64 * 1024 * 1024) return unknown('unsupported-size')
    // A caller-owned cache only stores the parsed boundaries. Revalidate the
    // binding and file identity above on every poll, even for unchanged logs.
    const stamp = [file, info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs].join('\0')
    const cached = binding.logCache?.get(binding.threadId)
    if (cached?.stamp === stamp) return { ...cached.result, projectIdConfirmed: row.project_id === binding.projectId }
    const input = createReadStream(file, { encoding: 'utf8', end: info.size - 1 })
    try {
      const result = await recordedTurns(createInterface({ input, crlfDelay: Infinity }), binding.threadId)
      if (result.state === 'historical') binding.logCache?.set(binding.threadId, { stamp, result })
      return { ...result, projectIdConfirmed: row.project_id === binding.projectId }
    } finally { input.destroy() }
  } catch { return unknown('read-unavailable') }
}

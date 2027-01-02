import { DatabaseSync } from 'node:sqlite'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { desktopMembership } from './desktop-membership.mjs'
import { validId } from './desktop.mjs'
import { inspectLocalThread, locateLocalRecord, noArchivedAncestor } from './local-records.mjs'

const CODEX_ORIGINATOR = 'Codex Desktop'
const DATABASE_NAME = 'state_5.sqlite'
const unavailable = () => ({ available: false, projects: [], threads: [] })
const uuidIsValid = value => validId(value)

function stripWindowsLongPathPrefix(value) {
  if (/^\\\\\?\\UNC\\/i.test(value)) return `\\\\${value.slice(8)}`
  if (/^\\\\\?\\/i.test(value)) return value.slice(4)
  return value
}

function canonicalWorkspace(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 32768 ||
      /[\u0000-\u001f\u007f]/.test(value)) return null

  try {
    const windowsValue = stripWindowsLongPathPrefix(value)
    if (/^[A-Za-z]:[\\/]/.test(windowsValue)) {
      const real = realpathSync.native(windowsValue)
      if (!/^[A-Za-z]:[\\/]/.test(real)) return null
      if (!statSync(real).isDirectory()) return null
      let normalized = path.win32.normalize(real)
      const root = path.win32.parse(normalized).root
      if (normalized.length > root.length) normalized = normalized.replace(/[\\/]+$/, '')
      return { value: normalized.toLocaleLowerCase('en-US'), localPath: normalized, flavor: 'win32' }
    }

    if (process.platform === 'win32' || !path.isAbsolute(value) || value.startsWith('//')) return null
    const real = realpathSync.native(value)
    if (!statSync(real).isDirectory()) return null
    return { value: path.normalize(real), localPath: real, flavor: 'posix' }
  } catch {
    return null
  }
}

function containsPath(root, candidate) {
  if (!root || !candidate || root.flavor !== candidate.flavor) return false
  const relative = root.flavor === 'win32'
    ? path.win32.relative(root.value, candidate.value)
    : path.relative(root.value, candidate.value)
  return relative === '' || (!path.isAbsolute(relative) && !path.win32.isAbsolute(relative) &&
    relative !== '..' && !relative.startsWith(`..${path.sep}`) && !relative.startsWith('..\\'))
}

function safeLabel(value, fallback) {
  if (typeof value !== 'string') return fallback
  const label = value.trim()
  if (!label || label.length > 512 || /[\u0000-\u001f\u007f]/.test(label) ||
      path.win32.isAbsolute(stripWindowsLongPathPrefix(label)) || path.posix.isAbsolute(label)) return fallback
  return [...label].slice(0, 120).join('') || fallback
}

function assertSchema(db) {
  const required = {
    threads: ['id', 'title', 'cwd', 'project_id', 'originator', 'archived',
      'source', 'thread_source', 'attached_thread_parent_id', 'agent_path'],
    projects: ['id', 'name'],
    project_roots: ['project_id', 'path']
  }
  for (const [table, wanted] of Object.entries(required)) {
    const columns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(row => row.name))
    if (wanted.some(column => !columns.has(column))) throw new Error('schema-unavailable')
  }
}

function sidebarTitles(home, ids) {
  const names = new Map()
  try {
    const file=path.join(home,'session_index.jsonl')
    const info=statSync(file)
    if (!info.isFile() || info.size>8*1024*1024 || path.relative(realpathSync.native(home),realpathSync.native(file))!=='session_index.jsonl') return names
    for(const line of readFileSync(file,'utf8').split('\n')){
      if(!line.trim())continue
      try{
        const row=JSON.parse(line)
        if(validId(row.id)&&(!ids||ids.includes(row.id)))names.set(row.id,safeLabel(row.thread_name,null))
      }catch{}
    }
  }catch{}
  return names
}

function readSnapshot(home, ids, withTitles = false, sidebar = false, full = false) {
  let db
  try {
    if (typeof home !== 'string' || !path.isAbsolute(home)) return null
    db = new DatabaseSync(path.join(home, DATABASE_NAME), { readOnly: true })
    db.exec('BEGIN')
    assertSchema(db)

    const projectRows = db.prepare(`
      SELECT p.id AS project_id, p.name AS project_name, pr.path AS project_root
      FROM projects AS p
      LEFT JOIN project_roots AS pr ON pr.project_id = p.id
      ORDER BY p.id
    `).all()
    const projects = new Map()
    for (const row of projectRows) {
      if (!uuidIsValid(row.project_id)) continue
      let project = projects.get(row.project_id)
      if (!project) {
        project = {
          id: row.project_id,
          name: safeLabel(row.project_name, 'Project'),
          roots: []
        }
        projects.set(row.project_id, project)
      }
      const root = canonicalWorkspace(row.project_root)
      if (root && !project.roots.some(existing => existing.flavor === root.flavor && existing.value === root.value)) {
        project.roots.push(root)
      }
    }

    const membership=full?desktopMembership(home,projects):null
    const rows = db.prepare(`
      SELECT id, originator, thread_source, attached_thread_parent_id, ${ids && !withTitles ? 'NULL AS title' : 'title'}, cwd, project_id
      FROM threads
      WHERE ${full?"originator IN (?, 'codex_work_desktop')":'originator = ?'} AND archived = 0
        AND source = 'vscode' AND thread_source IN ('user'${sidebar ? ", 'agent_created_thread'" : ''})
        AND ${full?"(attached_thread_parent_id IS NULL OR thread_source = 'user')":"attached_thread_parent_id IS NULL"} AND agent_path IS NULL
        ${full ? 'AND ' + noArchivedAncestor : ''}
        ${ids ? 'AND id IN (' + ids.map(() => '?').join(',') + ')' : ''}
      ORDER BY id DESC
    `).all(CODEX_ORIGINATOR, ...(ids ?? []))
    const titles=withTitles?sidebarTitles(home,ids):new Map()
    const threads = []
    for (const row of rows) {
      if (!uuidIsValid(row.id)) continue
      const assignment=membership?.assignment(row.id)
      if(assignment?.remote)continue
      if(row.attached_thread_parent_id!=null&&!validId(row.attached_thread_parent_id))continue
      const workspace = canonicalWorkspace(row.cwd)
      let project = uuidIsValid(row.project_id) ? projects.get(row.project_id) : null
      let projectAssociation = project ? 'explicit' : 'unknown'
      if(row.project_id==null && assignment){
        project=assignment.project
        projectAssociation=project?'sidebar':'unknown'
      }else if (row.project_id == null && workspace) {
        const matches = [...projects.values()].filter(candidate =>
          candidate.roots.some(root => containsPath(root, workspace)))
        if (matches.length === 1) {
          project = matches[0]
          projectAssociation = 'workspace-hint'
        }
      }
      threads.push({
        id: row.id,
        sourceKind:row.thread_source,
        sourceApp:row.originator,
        parent:row.attached_thread_parent_id,
        title: titles.get(row.id) || safeLabel(withTitles && typeof row.title==='string' ?
          row.title.trim().split(/[\r\n]/,1)[0].slice(0,240) : row.title, 'Untitled conversation'),
        projectId: project?.id ?? null,
        projectName: project?.name ?? null,
        projectAssociation,
        workspace: workspace?.value ?? null,
        localPath: workspace?.localPath ?? null,
        workspaceFlavor: workspace?.flavor ?? null
      })
    }

    if(membership){
      const rank=id=>id==null?Infinity:membership.order(id)
      threads.sort((a,b)=>rank(a.projectId)-rank(b.projectId))
      return {projects:new Map([...projects].sort(([a],[b])=>rank(a)-rank(b))),threads,ordered:true}
    }
    return { projects, threads }
  } catch {
    return null
  } finally {
    try { db?.close() } catch {}
  }
}

function publicThread(thread) {
  return {
    id: thread.id,
    title: thread.title,
    projectId: thread.projectId,
    projectName: thread.projectName,
    projectAssociation: thread.projectAssociation
  }
}

/**
 * Open the local Codex index read-only. list() returns a display-safe projection.
 * pinSelection() keeps the exact local identity inside a closure. A directory
 * hint by itself never adds a thread to an authorized selection.
 */
export function createLocalIndex({ sidebar = false, home = process.env.CODEX_HOME || path.join(homedir(), '.codex') } = {}) {
  function load(ids, withTitles, full=false) {
    const snapshot = readSnapshot(home, ids, withTitles, sidebar, full)
    return snapshot ? { available: true, ...snapshot } : null
  }

  // Only the standalone desktop panel uses this snapshot. Keep filesystem
  // identities in closures and never add them to the public list projection.
  function directory() {
    const snapshot=load(undefined,true,true)
    if(!snapshot)return unavailable()
    return {
      available:true,
      ordered:snapshot.ordered,
      projects:[...snapshot.projects.values()].map(({id,name})=>({id,name})),
      threads:snapshot.threads.map(item=>({
        ...publicThread(item),
        side:!!item.parent,
        workspace:item.localPath,
        identity:JSON.stringify([item.sourceKind,item.sourceApp,item.parent,item.workspace]),
        pin:()=>item.localPath?makePins([item],true):null
      }))
    }
  }
  function binding(item,logCache) {
    return {
      hostId:'local',threadId:item.id,projectId:item.projectId,
      panel:sidebar, ungrouped:sidebar && item.projectId===null,
      workspace:item.localPath,requireProjectId:item.projectAssociation==='explicit',
      pinnedAssociation:item.projectAssociation,pinnedSource:item.sourceKind,
      pinnedOrigin:item.sourceApp,pinnedParent:item.parent,logCache
    }
  }
  function makePins(pins,full=false) {
      const ids=pins.map(item=>item.id)
      function matched(titles = false) {
        const current = load(ids, titles,full)
        if (!current) return null
        const ordered = pins.map(pin => current.threads.find(item =>
          item.id === pin.id && item.sourceApp===pin.sourceApp && item.parent===pin.parent &&
          item.sourceKind === pin.sourceKind && item.projectId === pin.projectId &&
          item.projectAssociation === pin.projectAssociation && item.workspace === pin.workspace))
        return ordered.every(Boolean) ? ordered : null
      }
      const intact = () => !!matched()
      return Object.freeze({
        intact,
        names: () => matched(true)?.map(publicThread),
        locate(index) {
          const item = pins[index]
          if (!Number.isInteger(index) || !item || !intact()) return null
          return locateLocalRecord(home, binding(item))
        },
        async status(index, logCache) {
          const item = pins[index]
          if (!Number.isInteger(index) || !item || !intact()) return 'unknown'
          const record = await inspectLocalThread(home, binding(item, logCache))
          if (record.state !== 'historical' || !intact()) return 'unknown'
          return record.last.event
        }
      })
  }
  return Object.freeze({
    ...(sidebar ? {directory} : {}),
    list() {
      const snapshot = load(undefined, sidebar)
      if (!snapshot) return unavailable()
      return {
        available: true,
        projects: [...snapshot.projects.values()].map(project => ({
          id: project.id,
          name: project.name
        })),
        threads: snapshot.threads.map(publicThread)
      }
    },

    lookupThread(threadId) {
      if (!uuidIsValid(threadId)) return { available: false, thread: null, workspace: null }
      const snapshot = load()
      if (!snapshot) return { available: false, thread: null, workspace: null }
      const found = snapshot.threads.find(thread => thread.id === threadId)
      if (!found) return { available: true, thread: null, workspace: null }
      return {
        available: true,
        thread: publicThread(found),
        workspace: found.projectAssociation === 'explicit' ? found.workspace : null,
        workspaceFlavor: found.projectAssociation === 'explicit' ? found.workspaceFlavor : null
      }
    },

    pinSelection(targets) {
      if (!Array.isArray(targets) || !targets.length || targets.length > 20) return null
      const ids = targets.map(item => item?.threadId)
      if (!ids.every(validId) || new Set(ids).size !== targets.length) return null
      const selected = load(ids)
      if (!selected) return null
      const pins = []
      for (const target of targets) {
        if (!validId(target?.threadId) || !(validId(target.projectId) || (sidebar && target.projectId===null))) return null
        const item = selected.threads.find(thread => thread.id === target.threadId)
        if (!item?.localPath || item.projectId !== target.projectId) return null
        pins.push(item)
      }
      return makePins(pins)
    },

    async recordedStatus(threadId, projectId) {
      if (!uuidIsValid(threadId) || !uuidIsValid(projectId)) {
        return { state: 'unknown', reason: 'invalid-binding' }
      }
      const snapshot = load()
      if (!snapshot) return { state: 'unknown', reason: 'unavailable' }
      const thread = snapshot.threads.find(item => item.id === threadId)
      if (!thread || thread.projectId !== projectId || thread.projectAssociation !== 'explicit' || !thread.localPath) {
        return { state: 'unknown', reason: 'project-mismatch' }
      }
      return inspectLocalThread(home, {
        hostId: 'local', threadId, projectId, workspace: thread.localPath, requireProjectId: true
      })
    }
  })
}

export { canonicalWorkspace as canonicalizeLocalWorkspace }

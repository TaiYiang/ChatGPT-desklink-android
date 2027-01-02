import { spawn as nodeSpawn } from 'node:child_process'
import { realpath as nodeRealpath, stat as nodeStat } from 'node:fs/promises'
import path from 'node:path'

const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const maxOutputBytes = 64 * 1024

function isUuid(value) {
  return typeof value === 'string' && uuidPattern.test(value)
}

function isWithin(root, candidate, pathApi) {
  const relative = pathApi.relative(root, candidate)
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${pathApi.sep}`) &&
    !pathApi.isAbsolute(relative)
}

function isLocalWindowsPath(value) {
  return typeof value === 'string' && /^[A-Za-z]:[\\/]/.test(value) && !/[\u0000-\u001f\u007f]/.test(value)
}

function safeAbsoluteCandidate(value, installRoot, pathApi) {
  if (typeof value !== 'string') return null
  const candidate = value.trim()
  if (!isLocalWindowsPath(candidate)) return null
  const normalized = pathApi.normalize(candidate)
  if (!isWithin(installRoot, normalized, pathApi)) return null
  if (pathApi.basename(normalized).toLowerCase() !== 'codex.exe') return null
  return normalized
}

function boundedAppend(current, chunk) {
  const next = current + (Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk))
  return Buffer.byteLength(next, 'utf8') <= maxOutputBytes ? next : null
}

function runProcess(spawn, executable, args, { env, timeoutMs, signal, cwd }) {
  return new Promise(resolve => {
    if (signal?.aborted) {
      resolve({ started: false, aborted: true, definitelyNotStarted: true })
      return
    }

    let child
    try {
      child = spawn(executable, args, { shell: false, windowsHide: true, env, cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch {
      resolve({ started: false, spawnError: true, definitelyNotStarted: true })
      return
    }

    let started = Number.isInteger(child.pid) && child.pid > 0
    let stdout = ''
    let stderrSeen = false
    let finished = false
    let timer

    const cleanup = () => {
      if (timer) clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
    const finish = result => {
      if (finished) return
      finished = true
      cleanup()
      resolve({ started, ...result })
    }
    const terminate = () => {
      try { child.kill() } catch { /* The process may already have exited. */ }
    }
    const onAbort = () => {
      terminate()
      finish({ aborted: true })
    }

    child.once('spawn', () => { started = true })
    child.once('error', () => finish({ spawnError: true, definitelyNotStarted: !started }))
    child.once('close', (code, closeSignal) => finish({ code, closeSignal, stdout, stderrSeen }))
    child.stdout?.on('data', chunk => {
      const next = boundedAppend(stdout, chunk)
      if (next === null) {
        terminate()
        finish({ outputTooLarge: true })
      } else stdout = next
    })
    child.stderr?.on('data', () => { stderrSeen = true })

    if (signal) signal.addEventListener('abort', onAbort, { once: true })
    timer = setTimeout(() => {
      terminate()
      finish({ timedOut: true })
    }, timeoutMs)
    timer.unref?.()
    if (signal?.aborted) onAbort()
  })
}

/** Resolve only the first PATH result, and only when it is inside this user's Codex install. */
export async function resolveDesktopCodex({
  spawn = nodeSpawn,
  env = process.env,
  pathApi = path.win32,
  realpath = nodeRealpath,
  stat = nodeStat,
  timeoutMs = 5000,
  signal
} = {}) {
  const localAppData = env.LOCALAPPDATA
  const systemRoot = env.SystemRoot
  if (!isLocalWindowsPath(localAppData) || !isLocalWindowsPath(systemRoot) || signal?.aborted) return null
  const result = await runProcess(spawn, pathApi.join(systemRoot, 'System32', 'where.exe'), ['codex.exe'], {
    env, timeoutMs, signal, cwd: localAppData
  })
  if (!result.started || result.timedOut || result.aborted || result.spawnError ||
      result.code !== 0 || result.stderrSeen || result.outputTooLarge || typeof result.stdout !== 'string') return null

  // where.exe orders results by PATH precedence. Reject an unexpected first result instead
  // of silently selecting a later installation that did not win normal command resolution.
  const first = result.stdout.split(/\r?\n/).map(line => line.trim()).find(Boolean)
  const root = pathApi.resolve(localAppData, 'OpenAI', 'Codex', 'bin')
  const lexical = safeAbsoluteCandidate(first, root, pathApi)
  if (!lexical || signal?.aborted) return null
  try {
    const canonicalRoot = pathApi.resolve(await realpath(localAppData), 'OpenAI', 'Codex', 'bin')
    const canonicalExecutable = safeAbsoluteCandidate(await realpath(lexical), canonicalRoot, pathApi)
    if (!canonicalExecutable || !(await stat(canonicalExecutable)).isFile() || signal?.aborted) return null
    return canonicalExecutable
  } catch { return null }
}

/** Queue exactly once. A CLI receipt means queued, not that execution has completed. */
export async function queueDesktopMessage({
  threadId,
  text,
  spawn = nodeSpawn,
  env = process.env,
  pathApi = path.win32,
  realpath = nodeRealpath,
  stat = nodeStat,
  beforeSubmit = () => true,
  timeoutMs = 15000,
  signal
} = {}) {
  if (!isUuid(threadId) || typeof text !== 'string' || !text.trim() || text.length > 8000 || text.includes('\u0000')) {
    return { state: 'not-submitted' }
  }

  const executable = await resolveDesktopCodex({ spawn, env, pathApi, realpath, stat, timeoutMs, signal })
  if (!executable || signal?.aborted || !beforeSubmit()) return { state: 'not-submitted' }

  const result = await runProcess(spawn, executable, ['queue', '--thread', threadId, `--message=${text}`], {
    env, timeoutMs, signal, cwd: pathApi.dirname(executable)
  })
  if (result.definitelyNotStarted) return { state: 'not-submitted' }
  if (!result.started || result.spawnError || result.timedOut || result.aborted || result.outputTooLarge || result.code !== 0 || result.stderrSeen ||
      typeof result.stdout !== 'string') return { state: 'unconfirmed' }

  const match = /^Queued message ([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}) for thread ([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\.$/i.exec(result.stdout.trim())
  if (!match || match[2].toLowerCase() !== threadId.toLowerCase()) return { state: 'unconfirmed' }
  return { state: 'queued', queuedMessageId: match[1] }
}

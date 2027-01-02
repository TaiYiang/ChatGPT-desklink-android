import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import path from 'node:path'
import { queueDesktopMessage as queue, resolveDesktopCodex as resolve } from '../src/desktop-queue.mjs'

const env = { SystemRoot: 'C:\\Windows', LOCALAPPDATA: 'C:\\Users\\tester\\AppData\\Local', PATH: 'C:\\Users\\tester\\AppData\\Local\\OpenAI\\Codex\\bin' }
const exe = `${env.LOCALAPPDATA}\\OpenAI\\Codex\\bin\\abc123\\codex.exe`
const threadId = '01234567-89ab-cdef-0123-456789abcdef'
const queuedId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
const fileSystem = { realpath: async value => value, stat: async () => ({ isFile: () => true }) }
const resolveDesktopCodex = options => resolve({ ...fileSystem, ...options })
const queueDesktopMessage = options => queue({ ...fileSystem, ...options })

function fakeSpawn(steps) {
  const calls = []
  const spawn = (command, args, options) => {
    calls.push({ command, args, options })
    const step = steps.shift()
    if (!step) throw new Error('unexpected process')
    if (step.throw) throw new Error('hidden spawn error')
    const child = new EventEmitter()
    child.stdout = new PassThrough()
    child.stderr = new PassThrough()
    child.kill = () => { child.killed = true }
    step.beforeSpawnEvent?.(child)
    queueMicrotask(() => {
      if (step.noSpawn) {
        child.emit('error', new Error('hidden process error'))
        return
      }
      child.emit('spawn')
      if (step.stdout !== undefined) child.stdout.end(step.stdout)
      else child.stdout.end()
      if (step.stderr) child.stderr.end(step.stderr)
      else child.stderr.end()
      if (!step.hang) child.emit('close', step.code ?? 0, null)
    })
    return child
  }
  return { spawn, calls }
}

function lookupStep(output = `${exe}\r\n`) {
  return { stdout: output }
}

test('uses the first where.exe result only when it is inside the local Codex bin', async () => {
  const { spawn, calls } = fakeSpawn([lookupStep()])
  assert.equal(await resolveDesktopCodex({ spawn, env }), exe)
  assert.deepEqual(calls[0].args, ['codex.exe'])
  assert.equal(calls[0].options.shell, false)
  assert.equal(calls[0].command, 'C:\\Windows\\System32\\where.exe')
})

test('rejects PATH results outside the allowed install root and does not fall through', async () => {
  const outside = 'C:\\tools\\codex.exe'
  const { spawn } = fakeSpawn([lookupStep(`${outside}\r\n${exe}\r\n`)])
  assert.equal(await resolveDesktopCodex({ spawn, env }), null)
})

test('queues once with explicit args, shell disabled and no resume flag', async () => {
  const { spawn, calls } = fakeSpawn([
    lookupStep(),
    { stdout: `Queued message ${queuedId} for thread ${threadId}.\n` }
  ])
  const result = await queueDesktopMessage({ threadId, text: '纯文本续接', spawn, env })
  assert.deepEqual(result, { state: 'queued', queuedMessageId: queuedId })
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[1].args, ['queue', '--thread', threadId, '--message=纯文本续接'])
  assert.equal(calls[1].options.shell, false)
  assert.equal(calls[1].options.windowsHide, true)
})

test('does not accept a receipt for another thread or extra output', async () => {
  const { spawn } = fakeSpawn([lookupStep(), {
    stdout: `Queued message ${queuedId} for thread aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.\n`
  }])
  assert.deepEqual(await queueDesktopMessage({ threadId, text: 'x', spawn, env }), { state: 'unconfirmed' })

  const extra = fakeSpawn([lookupStep(), { stdout: `Queued message ${queuedId} for thread ${threadId}.\nwarning\n` }])
  assert.deepEqual(await queueDesktopMessage({ threadId, text: 'x', spawn: extra.spawn, env }), { state: 'unconfirmed' })
})

test('returns unconfirmed for stderr, nonzero exit and a command that hangs', async () => {
  for (const step of [
    { stdout: `Queued message ${queuedId} for thread ${threadId}.`, stderr: 'private details' },
    { stdout: `Queued message ${queuedId} for thread ${threadId}.`, code: 1 },
    { hang: true }
  ]) {
    const { spawn } = fakeSpawn([lookupStep(), step])
    const result = await queueDesktopMessage({ threadId, text: 'secret body', spawn, env, timeoutMs: 5 })
    assert.deepEqual(result, { state: 'unconfirmed' })
    assert.equal(JSON.stringify(result).includes('secret body'), false)
    assert.equal(JSON.stringify(result).includes('private details'), false)
  }
})

test('uses not-submitted only when the queue process never starts', async () => {
  const { spawn } = fakeSpawn([lookupStep(), { noSpawn: true }])
  assert.deepEqual(await queueDesktopMessage({ threadId, text: 'x', spawn, env }), { state: 'not-submitted' })
})

test('rejects invalid input without starting a process and never retries spawn errors', async () => {
  const { spawn, calls } = fakeSpawn([{ throw: true }])
  assert.deepEqual(await queueDesktopMessage({ threadId: 'not-uuid', text: 'x', spawn, env }), { state: 'not-submitted' })
  assert.equal(calls.length, 0)
  assert.deepEqual(await queueDesktopMessage({ threadId, text: 'x', spawn, env }), { state: 'not-submitted' })
  assert.equal(calls.length, 1)
})

test('accepts versioned install directories and rejects relative/non-Windows candidates', async () => {
  const base = path.win32.join(env.LOCALAPPDATA, 'OpenAI', 'Codex', 'bin')
  const { spawn } = fakeSpawn([lookupStep(`${path.win32.join(base, 'version-hash', 'codex.exe')}\r\n`)] )
  assert.equal(await resolveDesktopCodex({ spawn, env }), path.win32.join(base, 'version-hash', 'codex.exe'))

  const relative = fakeSpawn([lookupStep('codex.exe\r\n')])
  assert.equal(await resolveDesktopCodex({ spawn: relative.spawn, env }), null)
})

test('refuses a junction or symlink resolving outside the expected install location', async () => {
  const { spawn } = fakeSpawn([lookupStep()])
  assert.equal(await resolveDesktopCodex({
    spawn, env, realpath: async candidate => candidate === exe ? 'C:\\elsewhere\\codex.exe' : candidate
  }), null)
})

test('cancellation after calling spawn is uncertain even before the spawn event', async () => {
  const controller = new AbortController()
  const { spawn, calls } = fakeSpawn([lookupStep(), {
    beforeSpawnEvent: () => controller.abort(),
    stdout: `Queued message ${queuedId} for thread ${threadId}.`,
    hang: true
  }])
  assert.deepEqual(await queueDesktopMessage({
    spawn, env, threadId, text: '--resume', signal: controller.signal
  }), { state: 'unconfirmed' })
  assert.equal(calls[1].args.at(-1), '--message=--resume')
})

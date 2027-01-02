import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { confirmedReply, liveStatus } from '../src/desktop.mjs'
import { recordedTurns, inspectLocalThread } from '../src/local-records.mjs'

const threadId = randomUUID(), projectId = randomUUID(), turnId = randomUUID()
const binding = { threadId, hostId: 'local', projectId }
const thread = { id: threadId, hostId: 'local', kind: 'codex', projectId, title: '测试', status: 'active' }
const receipt = { threadId, turnId }
const sample = {
  timedOut: false,
  wake: { reason: 'turnCompleted', hostId: 'local', threadId, turnId },
  polls: [{
    thread: { id: threadId, hostId: 'local' },
    latestTurn: { id: turnId, status: 'completed', error: null },
    latestAssistantMessage: { turnId, phase: 'final_answer', text: '测试结果' }
  }]
}

test('识别运行、空闲和未知，不根据标题猜测归属', () => {
  assert.equal(liveStatus(binding, thread), 'running')
  assert.equal(liveStatus(binding, { ...thread, status: { type: 'idle' } }), 'idle')
  for (const patch of [{ projectId: null }, { projectId: randomUUID() }, { id: randomUUID() },
    { status: 'notLoaded' }, { hostId: 'remote' }, { kind: 'chatgpt' }, { archived: true }]) {
    assert.equal(liveStatus(binding, { ...thread, ...patch }), 'unknown')
  }
})

test('等待输入与等待审批分开，未知标记不冒充运行中', () => {
  for (const [flag, expected] of [['waitingOnUserInput', 'waitingInput'],
    ['waitingOnApproval', 'waitingApproval'], ['newFlag', 'unknown']]) {
    assert.equal(liveStatus(binding, { ...thread, activeFlags: [flag] }), expected)
  }
})

test('只返回同一个本机会话、同一轮次的最终答复', () => {
  assert.equal(confirmedReply(binding, receipt, sample), '测试结果')
  assert.equal(confirmedReply(binding, { ...receipt, hostId: 'other' }, sample), null)
  assert.equal(confirmedReply(binding, { ...receipt, threadId: randomUUID() }, sample), null)
  assert.equal(confirmedReply(binding, null, sample), null)
})

for (const [label, invalidate] of [
  ['等待超时', r => { r.timedOut = true }],
  ['错会话', r => { r.polls[0].thread.id = randomUUID() }],
  ['错主机', r => { r.wake.hostId = 'remote' }],
  ['错轮次', r => { r.wake.turnId = randomUUID() }],
  ['旧回复', r => { r.polls[0].latestAssistantMessage.turnId = randomUUID() }],
  ['进度消息', r => { r.polls[0].latestAssistantMessage.phase = 'commentary' }],
  ['轮次失败', r => { r.polls[0].latestTurn.status = 'failed' }],
  ['重复回执', r => { r.polls.push(r.polls[0]) }]
]) {
  test(label + '时不返回正文', () => {
    const copy = structuredClone(sample)
    invalidate(copy)
    assert.equal(confirmedReply(binding, receipt, copy), null)
  })
}

const meta = JSON.stringify({ type: 'session_meta', payload: { id: threadId } })
const event = (type, id = turnId, extra = {}) => JSON.stringify({
  type: 'event_msg', payload: { type, turn_id: id, ...extra }
})
const start = event('task_started')
const end = event('task_complete', turnId, { last_agent_message: '不要导出' })

test('本地记录只报告历史事件，不返回正文，不推断实时运行', async () => {
  const partial = await recordedTurns([meta, start], threadId)
  assert.equal(partial.state, 'historical')
  assert.equal(partial.last.event, 'started')
  const full = await recordedTurns([meta, start, end], threadId)
  assert.deepEqual(full, { state: 'historical', last: { turnId, event: 'completed' }, completed: 1 })
})

test('日志截断、跨会话、缺少开始或轮次不匹配时不确认完成', async () => {
  for (const lines of [[meta, start, '{'], [start, end], [meta, end],
    [meta, start, event('task_complete', randomUUID())]]) {
    assert.equal((await recordedTurns(lines, threadId)).state, 'unknown')
  }
  assert.equal((await recordedTurns([meta, start, end], randomUUID())).state, 'unknown')
})

test('中断或错误不计入完成数', async () => {
  for (const stop of [event('turn_aborted'), event('task_complete', turnId, { error: 'x' })]) {
    assert.equal((await recordedTurns([meta, start, stop], threadId)).completed, 0)
  }
})

test('非本机或缺少授权绑定时拒绝读取本地记录', async () => {
  assert.equal((await inspectLocalThread(null, { ...binding, hostId: 'remote' })).reason, 'invalid-binding')
  assert.equal((await inspectLocalThread(null, null)).reason, 'invalid-binding')
})

test('本地数据库缺项目 ID 时只返回历史，项目冲突、外部文件和归档均不读', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wechat-desktop-test-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const target = { ...binding, workspace: home }
  const file = join(home, 'sessions', 'rollout-' + threadId + '.jsonl')
  mkdirSync(join(home, 'sessions'))
  writeFileSync(file, [meta, start, end].join('\n'))
  const db = new DatabaseSync(join(home, 'state_5.sqlite'))
  try {
    db.exec('CREATE TABLE threads (id TEXT PRIMARY KEY, cwd TEXT, project_id TEXT, originator TEXT, archived INT, rollout_path TEXT)')
    db.prepare('INSERT INTO threads VALUES (?, ?, NULL, ?, 0, ?)').run(threadId, home, 'Codex Desktop', file)
    const record = await inspectLocalThread(home, target)
    assert.equal(record.completed, 1)
    assert.equal(record.projectIdConfirmed, false)
    assert.equal((await inspectLocalThread(home, { ...target, workspace: tmpdir() })).reason, 'workspace-mismatch')
    db.prepare('UPDATE threads SET project_id=?').run(randomUUID())
    assert.equal((await inspectLocalThread(home, target)).reason, 'project-mismatch')
    const other = join(home, 'rollout-' + threadId + '.jsonl')
    writeFileSync(other, 'private')
    db.prepare('UPDATE threads SET project_id=?, rollout_path=?').run(projectId, other)
    assert.equal((await inspectLocalThread(home, target)).reason, 'invalid-path')
    db.prepare('UPDATE threads SET archived=1, rollout_path=?').run(file)
    assert.equal((await inspectLocalThread(home, target)).reason, 'unavailable')
  } finally { db.close() }
})

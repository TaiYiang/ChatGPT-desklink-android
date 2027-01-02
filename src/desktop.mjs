// 入口参数来自本机确认过的绑定，微信消息不得直接指定会话 ID。
export const validId = id => typeof id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)

// 桌面列表包含项目 ID，单条详情可能不含。缺失时需重新查列表。
export function liveStatus(binding, thread) {
  if (binding?.hostId !== 'local' || !validId(binding.threadId) ||
      thread?.kind !== 'codex' || thread.hostId !== binding.hostId ||
      thread.id !== binding.threadId || !binding.projectId ||
      thread.projectId !== binding.projectId || thread.archived) return 'unknown'
  const flags = thread.status?.activeFlags ?? thread.activeFlags ?? []
  const state = thread.status?.type ?? thread.status
  if (state === 'idle') return 'idle'
  if (state !== 'active' || !Array.isArray(flags)) return 'unknown'
  if (flags.includes('waitingOnApproval')) return 'waitingApproval'
  if (flags.includes('waitingOnUserInput')) return 'waitingInput'
  return flags.length ? 'unknown' : 'running'
}

// 授权和撤权检查由调用者负责。这里只核对发送回执、完成通知和最终答复。
export function confirmedReply(binding, receipt, result) {
  if (binding?.hostId !== 'local' || !binding.projectId || !validId(binding.threadId) ||
      receipt?.threadId !== binding.threadId || !validId(receipt.turnId) ||
      (receipt.hostId != null && receipt.hostId !== binding.hostId) ||
      result?.timedOut !== false || result.wake?.reason !== 'turnCompleted' ||
      result.wake.hostId !== binding.hostId || result.wake.threadId !== binding.threadId ||
      result.wake.turnId !== receipt.turnId || !Array.isArray(result.polls)) return null
  const matches = result.polls.filter(p => p?.thread?.id === binding.threadId &&
    p.thread.hostId === binding.hostId && p.latestTurn?.id === receipt.turnId)
  if (matches.length !== 1) return null
  const { latestTurn, latestAssistantMessage: reply } = matches[0]
  if (latestTurn.status !== 'completed' || latestTurn.error || reply?.phase !== 'final_answer' ||
      reply.turnId !== receipt.turnId || typeof reply.text !== 'string' || !reply.text.trim()) return null
  return reply.text
}

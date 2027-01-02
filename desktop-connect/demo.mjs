// Isolated fixture. No dependency on the local Codex index or user settings.
export function createDemoIndex() {
  const threads = [
    ['alpha', '示例 · 移动界面', '状态同步', 'completed'],
    ['alpha', '示例 · 移动界面', '连接测试', 'started'],
    ['beta', '示例 · 使用说明', '连接测试', 'failed']
  ].map(([projectId,projectName,title,event], i) => ({
    id: String(i), projectId, projectName, title, event, projectAssociation:'explicit'
  }))
  return {
    list: () => ({available:true, threads}),
    pinSelection(targets) {
      const selected=targets.map(t=>threads.find(r=>r.id===t.threadId && r.projectId===t.projectId))
      return {intact:()=>selected.every(Boolean),status:async i=>selected[i].event}
    }
  }
}

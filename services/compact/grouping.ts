import type { Message } from '../../types/message.js'

/**
 * 在API轮边界处对消息进行分组：每个API往返一组。
 * 当新的助手响应开始时（与前一个助手的message.id不同），边界触发。
 * 对于格式良好的对话，这是一个API安全的分割点 — API合同要求每个
 * tool_use在下一个助手轮次之前得到解决，因此配对有效性从助手ID边界中得出。
 * 对于格式错误的输入（在恢复/截断后悬挂的tool_use），分叉的
 * ensureToolResultPairing在API时修复分割。
 *
 * 用更细粒度的API轮分组替换先前的人类轮次分组（仅在真实用户提示处的边界），
 * 允许反应式压缩在单提示代理会话（SDK/CCR/eval调用者）上运行，
 * 其中整个工作负载是一个人类轮次。
 *
 * 提取到其自己的文件以打破compact.ts ↔ compactMessages.ts循环（CC-1180）—
 * 该循环足够改变模块初始化顺序，以在CI分片2中暴露潜在的ws CJS/ESM解析竞争。
 */
export function groupMessagesByApiRound(messages: Message[]): Message[][] {
  const groups: Message[][] = []
  let current: Message[] = []
  // 最近看到的助手的message.id。这是唯一的边界门：来自同一API响应的流块共享一个
  // id，因此边界仅在真正新一轮开始时触发。
  // normalizeMessages为每个内容块生成一个AssistantMessage，并且
  // StreamingToolExecutor在块之间实时交错tool_results
  // （ yield 顺序，不是连接顺序 — 见query.ts:613）。id检查
  // 正确地将`[tu_A(id=X), result_A, tu_B(id=X)]`保持在一个组中。
  let lastAssistantId: string | undefined

  // 在格式良好的对话中，API合同保证每个
  // tool_use在下一个助手轮次之前得到解决，因此仅lastAssistantId
  // 就是足够的边界门。跟踪未解决的tool_use ID
  // 只会在对话格式错误时工作（在从部分批处理恢复或max_tokens截断后悬挂的tool_use）—
  // 在这种情况下，它会永远关闭门，将所有后续轮次合并到
  // 一个组中。我们让这些边界触发；摘要器分叉自己的
  // ensureToolResultPairing在claude.ts:1136处修复API时的悬挂tu。
  for (const msg of messages) {
    if (
      msg.type === 'assistant' &&
      msg.message.id !== lastAssistantId &&
      current.length > 0
    ) {
      groups.push(current)
      current = [msg]
    } else {
      current.push(msg)
    }
    if (msg.type === 'assistant') {
      lastAssistantId = msg.message.id
    }
  }

  if (current.length > 0) {
    groups.push(current)
  }
  return groups
}

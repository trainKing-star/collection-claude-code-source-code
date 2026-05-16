import { updateSessionBridgeId } from '../utils/concurrentSessions.js'
import type { ReplBridgeHandle } from './replBridge.js'
import { toCompatSessionId } from './sessionIdCompat.js'

/**
 * 指向活动 REPL 桥接句柄的全局指针，以便 useReplBridge 的 React 树外部的调用者
 *（工具、斜杠命令）可以调用诸如 subscribePR 之类的句柄方法。与 bridgeDebug.ts 相同的
 * 每进程一个桥接的理由 — 句柄的闭包捕获了创建会话的 sessionId 和 getAccessToken，
 * 独立重新派生这些（BriefTool/upload.ts 模式）会有 staging/prod 令牌不一致的风险。
 *
 * 在 useReplBridge.tsx 初始化完成时设置；在拆除时清除。
 */

let handle: ReplBridgeHandle | null = null

export function setReplBridgeHandle(h: ReplBridgeHandle | null): void {
  handle = h
  // Publish (or clear) our bridge session ID in the session record so other
  // local peers can dedup us out of their bridge list — local is preferred.
  void updateSessionBridgeId(getSelfBridgeCompatId() ?? null).catch(() => {})
}

export function getReplBridgeHandle(): ReplBridgeHandle | null {
  return handle
}

/**
 * 我们自己的桥接会话 ID，采用 API 在 /v1/sessions 响应中返回的 session_* 兼容格式
 * — 如果桥接未连接，则为 undefined。
 */
export function getSelfBridgeCompatId(): string | undefined {
  const h = getReplBridgeHandle()
  return h ? toCompatSessionId(h.bridgeSessionId) : undefined
}

import {
  getClaudeAiBaseUrl,
  getRemoteSessionUrl,
} from '../constants/product.js'
import { stringWidth } from '../ink/stringWidth.js'
import { formatDuration, truncateToWidth } from '../utils/format.js'
import { getGraphemeSegmenter } from '../utils/intl.js'

/** 桥接状态机状态。 */
export type StatusState =
  | 'idle'
  | 'attached'
  | 'titled'
  | 'reconnecting'
  | 'failed'

/** 工具活动行在最后一次 tool_start 后保持可见的时间（毫秒）。 */
export const TOOL_DISPLAY_EXPIRY_MS = 30_000

/** 微光动画 tick 的间隔（毫秒）。 */
export const SHIMMER_INTERVAL_MS = 150

export function timestamp(): string {
  const now = new Date()
  const h = String(now.getHours()).padStart(2, '0')
  const m = String(now.getMinutes()).padStart(2, '0')
  const s = String(now.getSeconds()).padStart(2, '0')
  return `${h}:${m}:${s}`
}

export { formatDuration, truncateToWidth as truncatePrompt }

/** 为轨迹显示缩写工具活动摘要。 */
export function abbreviateActivity(summary: string): string {
  return truncateToWidth(summary, 30)
}

/** 构建桥接器空闲时显示的连接 URL。 */
export function buildBridgeConnectUrl(
  environmentId: string,
  ingressUrl?: string,
): string {
  const baseUrl = getClaudeAiBaseUrl(undefined, ingressUrl)
  return `${baseUrl}/code?bridge=${environmentId}`
}

/**
 * 构建会话附加时显示的会话 URL。委托给
 * getRemoteSessionUrl 进行 cse_→session_ 前缀翻译，然后附加
 * v1 特定的 ?bridge={environmentId} 查询。
 */
export function buildBridgeSessionUrl(
  sessionId: string,
  environmentId: string,
  ingressUrl?: string,
): string {
  return `${getRemoteSessionUrl(sessionId, ingressUrl)}?bridge=${environmentId}`
}

/** 计算反向扫描微光动画的微光索引。 */
export function computeGlimmerIndex(
  tick: number,
  messageWidth: number,
): number {
  const cycleLength = messageWidth + 20
  return messageWidth + 10 - (tick % cycleLength)
}

/**
 * 按视觉列位置将文本分割为三个段，用于微光渲染。
 *
 * 使用字形分割和 `stringWidth`，以便分割对于
 * 多字节字符、表情符号和 CJK 字形是正确的。
 *
 * 返回 `{ before, shimmer, after }` 字符串。两个渲染器（bridgeUI.ts 中的 chalk 和
 * bridge.tsx 中的 React/Ink）都对这些段应用自己的着色。
 */
export function computeShimmerSegments(
  text: string,
  glimmerIndex: number,
): { before: string; shimmer: string; after: string } {
  const messageWidth = stringWidth(text)
  const shimmerStart = glimmerIndex - 1
  const shimmerEnd = glimmerIndex + 1

  // When shimmer is offscreen, return all text as "before"
  if (shimmerStart >= messageWidth || shimmerEnd < 0) {
    return { before: text, shimmer: '', after: '' }
  }

  // Split into at most 3 segments by visual column position
  const clampedStart = Math.max(0, shimmerStart)
  let colPos = 0
  let before = ''
  let shimmer = ''
  let after = ''
  for (const { segment } of getGraphemeSegmenter().segment(text)) {
    const segWidth = stringWidth(segment)
    if (colPos + segWidth <= clampedStart) {
      before += segment
    } else if (colPos > shimmerEnd) {
      after += segment
    } else {
      shimmer += segment
    }
    colPos += segWidth
  }

  return { before, shimmer, after }
}

/** 从连接状态计算的桥接状态标签和颜色。 */
export type BridgeStatusInfo = {
  label:
    | '远程控制失败'
    | '远程控制重连中'
    | '远程控制活跃'
    | '远程控制连接中\u2026'
  color: 'error' | 'warning' | 'success'
}

/** 从桥接连接状态派生状态标签和颜色。 */
export function getBridgeStatus({
  error,
  connected,
  sessionActive,
  reconnecting,
}: {
  error: string | undefined
  connected: boolean
  sessionActive: boolean
  reconnecting: boolean
}): BridgeStatusInfo {
  if (error) return { label: '远程控制失败', color: 'error' }
  if (reconnecting)
    return { label: '远程控制重连中', color: 'warning' }
  if (sessionActive || connected)
    return { label: '远程控制活跃', color: 'success' }
  return { label: '远程控制连接中\u2026', color: 'warning' }
}

/** 桥接器空闲时（就绪状态）显示的页脚文本。 */
export function buildIdleFooterText(url: string): string {
  return `Code everywhere with the Claude app or ${url}`
}

/** 会话激活时（已连接状态）显示的页脚文本。 */
export function buildActiveFooterText(url: string): string {
  return `Continue coding in the Claude app or ${url}`
}

/** 桥接器失败时显示的页脚文本。 */
export const FAILED_FOOTER_TEXT = 'Something went wrong, please try again'

/**
 * 将文本包装在 OSC 8 终端超链接中。出于布局目的，视觉宽度为零。
 * strip-ansi（stringWidth 使用）正确剥离这些序列，因此
 * bridgeUI.ts 中的 countVisualLines 保持准确。
 */
export function wrapWithOsc8Link(text: string, url: string): string {
  return `\x1b]8;;${url}\x07${text}\x1b]8;;\x07`
}

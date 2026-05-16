import type {
  Base64ImageSource,
  ContentBlockParam,
  ImageBlockParam,
} from '@anthropic-ai/sdk/resources/messages.mjs'
import type { UUID } from 'crypto'
import type { SDKMessage } from '../entrypoints/agentSdkTypes.js'
import { detectImageFormatFromBase64 } from '../utils/imageResizer.js'

/**
 * 处理来自桥接的入站用户消息，提取内容和 UUID 以便入队。
 * 支持字符串内容和 ContentBlockParam[]（例如包含图像的消息）。
 *
 * 规范化来自桥接客户端的图像块，这些客户端可能使用驼峰式 `mediaType`
 * 而不是蛇形 `media_type`（mobile-apps#5825）。
 *
 * 返回提取的字段，如果消息应被跳过（非用户类型、缺少/空内容）则返回 undefined。
 */
export function extractInboundMessageFields(
  msg: SDKMessage,
):
  | { content: string | Array<ContentBlockParam>; uuid: UUID | undefined }
  | undefined {
  if (msg.type !== 'user') return undefined
  const content = msg.message?.content
  if (!content) return undefined
  if (Array.isArray(content) && content.length === 0) return undefined

  const uuid =
    'uuid' in msg && typeof msg.uuid === 'string'
      ? (msg.uuid as UUID)
      : undefined

  return {
    content: Array.isArray(content) ? normalizeImageBlocks(content) : content,
    uuid,
  }
}

/**
 * 规范化来自桥接客户端的图像内容块。iOS/Web 客户端可能发送 `mediaType`（驼峰式）
 * 而不是 `media_type`（蛇形），或者完全省略该字段。没有规范化，坏块会毒害会话 —
 * 每个后续的 API 调用都会失败，错误为 "media_type: Field required"。
 *
 * 快速路径扫描在不需要规范化时返回原始数组引用（快乐路径上零分配）。
 */
export function normalizeImageBlocks(
  blocks: Array<ContentBlockParam>,
): Array<ContentBlockParam> {
  if (!blocks.some(isMalformedBase64Image)) return blocks

  return blocks.map(block => {
    if (!isMalformedBase64Image(block)) return block
    const src = block.source as unknown as Record<string, unknown>
    const mediaType =
      typeof src.mediaType === 'string' && src.mediaType
        ? src.mediaType
        : detectImageFormatFromBase64(block.source.data)
    return {
      ...block,
      source: {
        type: 'base64' as const,
        media_type: mediaType as Base64ImageSource['media_type'],
        data: block.source.data,
      },
    }
  })
}

function isMalformedBase64Image(
  block: ContentBlockParam,
): block is ImageBlockParam & { source: Base64ImageSource } {
  if (block.type !== 'image' || block.source?.type !== 'base64') return false
  return !(block.source as unknown as Record<string, unknown>).media_type
}

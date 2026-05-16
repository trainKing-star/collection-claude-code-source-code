/**
 * 共享桥接认证/URL 解析。整合了之前在十几个文件中复制粘贴的
 * 仅 ant 的 CLAUDE_BRIDGE_* 开发覆盖 — inboundAttachments、
 * BriefTool/upload、bridgeMain、initReplBridge、remoteBridgeCore、
 * 守护进程工作器、/rename、/remote-control。
 *
 * 两层结构：*Override() 返回仅 ant 的环境变量（或 undefined）；
 * 非 Override 版本回退到真实的 OAuth 存储/配置。
 * 与不同认证源组合的调用者（例如使用 IPC 认证的守护进程工作器）
 * 直接使用 Override 获取器。
 */

import { getOauthConfig } from '../constants/oauth.js'
import { getClaudeAIOAuthTokens } from '../utils/auth.js'

/** 仅 ant 的开发覆盖：CLAUDE_BRIDGE_OAUTH_TOKEN，否则为 undefined。 */
export function getBridgeTokenOverride(): string | undefined {
  return (
    (process.env.USER_TYPE === 'ant' &&
      process.env.CLAUDE_BRIDGE_OAUTH_TOKEN) ||
    undefined
  )
}

/** 仅 ant 的开发覆盖：CLAUDE_BRIDGE_BASE_URL，否则为 undefined。 */
export function getBridgeBaseUrlOverride(): string | undefined {
  return (
    (process.env.USER_TYPE === 'ant' && process.env.CLAUDE_BRIDGE_BASE_URL) ||
    undefined
  )
}

/**
 * 桥接 API 调用的访问令牌：优先使用开发覆盖，然后是 OAuth
 * 密钥链。Undefined 表示 "未登录"。
 */
export function getBridgeAccessToken(): string | undefined {
  return getBridgeTokenOverride() ?? getClaudeAIOAuthTokens()?.accessToken
}

/**
 * 桥接 API 调用的基础 URL：优先使用开发覆盖，然后是生产
 * OAuth 配置。始终返回一个 URL。
 */
export function getBridgeBaseUrl(): string {
  return getBridgeBaseUrlOverride() ?? getOauthConfig().BASE_API_URL
}

export const PRODUCT_URL = 'https://claude.com/claude-code'

// Claude Code Remote session URLs
export const CLAUDE_AI_BASE_URL = 'https://claude.ai'
export const CLAUDE_AI_STAGING_BASE_URL = 'https://claude-ai.staging.ant.dev'
export const CLAUDE_AI_LOCAL_BASE_URL = 'http://localhost:4000'

/**
 * 确定我们是否在远程会话的暂存环境中。
 * 检查会话ID格式和入口URL。
 */
export function isRemoteSessionStaging(
  sessionId?: string,
  ingressUrl?: string,
): boolean {
  return (
    sessionId?.includes('_staging_') === true ||
    ingressUrl?.includes('staging') === true
  )
}

/**
 * 确定我们是否在远程会话的本地开发环境中。
 * 检查会话ID格式（例如 `session_local_...`）和入口URL。
 */
export function isRemoteSessionLocal(
  sessionId?: string,
  ingressUrl?: string,
): boolean {
  return (
    sessionId?.includes('_local_') === true ||
    ingressUrl?.includes('localhost') === true
  )
}

/**
 * 根据环境获取Claude AI的基础URL。
 */
export function getClaudeAiBaseUrl(
  sessionId?: string,
  ingressUrl?: string,
): string {
  if (isRemoteSessionLocal(sessionId, ingressUrl)) {
    return CLAUDE_AI_LOCAL_BASE_URL
  }
  if (isRemoteSessionStaging(sessionId, ingressUrl)) {
    return CLAUDE_AI_STAGING_BASE_URL
  }
  return CLAUDE_AI_BASE_URL
}

/**
 * 获取远程会话的完整会话URL。
 *
 * cse_→session_ 转换是一个由tengu_bridge_repl_v2_cse_shim_enabled（参见isCseShimEnabled）控制的临时垫片。
 * Worker端点（/v1/code/sessions/{id}/worker/*）需要 `cse_*`，但claude.ai
 * 前端当前使用 `session_*` 进行路由（compat/convert.go:27 验证TagSession）。
 * UUID主体相同，只是标签前缀不同。一旦服务器按environment_kind标记
 * 并且前端直接接受 `cse_*`，就可以关闭此垫片。对于已经是 `session_*` 形式的ID，此操作无效果。
 * 有关规范帮助程序，请参见src/bridge/sessionIdCompat.ts中的toCompatSessionId（此处延迟导入
 * 以在模块加载时保持constants/为依赖图的叶节点）。
 */
export function getRemoteSessionUrl(
  sessionId: string,
  ingressUrl?: string,
): string {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { toCompatSessionId } =
    require('../bridge/sessionIdCompat.js') as typeof import('../bridge/sessionIdCompat.js')
  /* eslint-enable @typescript-eslint/no-require-imports */
  const compatId = toCompatSessionId(sessionId)
  const baseUrl = getClaudeAiBaseUrl(compatId, ingressUrl)
  return `${baseUrl}/code/${compatId}`
}

import axios from 'axios'
import { jsonParse, jsonStringify } from '../utils/slowOperations.js'
import type { WorkSecret } from './types.js'

/** 解码 base64url 编码的工作密钥并验证其版本。 */
export function decodeWorkSecret(secret: string): WorkSecret {
  const json = Buffer.from(secret, 'base64url').toString('utf-8')
  const parsed: unknown = jsonParse(json)
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !('version' in parsed) ||
    parsed.version !== 1
  ) {
    throw new Error(
      `Unsupported work secret version: ${parsed && typeof parsed === 'object' && 'version' in parsed ? parsed.version : 'unknown'}`,
    )
  }
  const obj = parsed as Record<string, unknown>
  if (
    typeof obj.session_ingress_token !== 'string' ||
    obj.session_ingress_token.length === 0
  ) {
    throw new Error(
      'Invalid work secret: missing or empty session_ingress_token',
    )
  }
  if (typeof obj.api_base_url !== 'string') {
    throw new Error('Invalid work secret: missing api_base_url')
  }
  return parsed as WorkSecret
}

/**
 * 从 API 基础 URL 和会话 ID 构建 WebSocket SDK URL。
 * 去除 HTTP(S) 协议并构建 ws(s):// 入口 URL。
 *
 * 对于 localhost 使用 /v2/（直接到 session-ingress，无 Envoy 重写）
 * 对于生产环境使用 /v1/（Envoy 将 /v1/ 重写为 /v2/）。
 */
export function buildSdkUrl(apiBaseUrl: string, sessionId: string): string {
  const isLocalhost =
    apiBaseUrl.includes('localhost') || apiBaseUrl.includes('127.0.0.1')
  const protocol = isLocalhost ? 'ws' : 'wss'
  const version = isLocalhost ? 'v2' : 'v1'
  const host = apiBaseUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '')
  return `${protocol}://${host}/${version}/session_ingress/ws/${sessionId}`
}

/**
 * 比较两个会话 ID，无论它们的标记 ID 前缀如何。
 *
 * 标记 ID 的形式为 {tag}_{body} 或 {tag}_staging_{body}，其中 body 编码了一个 UUID。
 * CCR v2 的兼容层向 v1 API 客户端返回 `session_*`（compat/convert.go:41），
 * 但基础设施层（sandbox-gateway 工作队列、工作轮询响应）使用 `cse_*`（compat/CLAUDE.md:13）。
 * 两者都有相同的底层 UUID。
 *
 * 没有这个函数，当 ccr_v2_compat_enabled 门控开启时，replBridge 会在工作接收检查时
 * 将自己的会话拒绝为"外部"会话。
 */
export function sameSessionId(a: string, b: string): boolean {
  if (a === b) return true
  // body 是最后一个下划线之后的所有内容 — 这可以处理 `{tag}_{body}` 和 `{tag}_staging_{body}` 两种形式。
  const aBody = a.slice(a.lastIndexOf('_') + 1)
  const bBody = b.slice(b.lastIndexOf('_') + 1)
  // 防止没有下划线的 ID（裸 UUID）：lastIndexOf 返回 -1，
  // slice(0) 返回整个字符串，而我们已经在上面检查了 a === b。
  // 要求最小长度以避免在短后缀上的意外匹配
  //（例如，来自格式错误 ID 的单字符标记残余）。
  return aBody.length >= 4 && aBody === bBody
}

/**
 * 从 API 基础 URL 和会话 ID 构建 CCR v2 会话 URL。
 * 与 buildSdkUrl 不同，这返回一个 HTTP(S) URL（不是 ws://）并指向
 * /v1/code/sessions/{id} — 子 CC 将从这个基础 URL 派生 SSE 流路径
 * 和工作器端点。
 */
export function buildCCRv2SdkUrl(
  apiBaseUrl: string,
  sessionId: string,
): string {
  const base = apiBaseUrl.replace(/\/+$/, '')
  return `${base}/v1/code/sessions/${sessionId}`
}

/**
 * 将此桥接注册为 CCR v2 会话的工作器。
 * 返回 worker_epoch，必须将其传递给子 CC 进程，
 * 以便其 CCRClient 可以在每个心跳/状态/事件请求中包含它。
 *
 * 镜像环境管理器在容器路径中所做的操作
 *（api-go/environment-manager/cmd/cmd_task_run.go RegisterWorker）。
 */
export async function registerWorker(
  sessionUrl: string,
  accessToken: string,
): Promise<number> {
  const response = await axios.post(
    `${sessionUrl}/worker/register`,
    {},
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'anthropic-version': '2023-06-01',
      },
      timeout: 10_000,
    },
  )
  // protojson serializes int64 as a string to avoid JS number precision loss;
  // the Go side may also return a number depending on encoder settings.
  const raw = response.data?.worker_epoch
  const epoch = typeof raw === 'string' ? Number(raw) : raw
  if (
    typeof epoch !== 'number' ||
    !Number.isFinite(epoch) ||
    !Number.isSafeInteger(epoch)
  ) {
    throw new Error(
      `registerWorker: invalid worker_epoch in response: ${jsonStringify(response.data)}`,
    )
  }
  return epoch
}

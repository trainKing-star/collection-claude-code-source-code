/**
 * 共享分析配置
 *
 * 用于确定何时应禁用分析的通用逻辑
 * 跨所有分析系统（Datadog, 1P）
 */

import { isEnvTruthy } from '../../utils/envUtils.js'
import { isTelemetryDisabled } from '../../utils/privacyLevel.js'

/**
 * 检查分析操作是否应被禁用
 *
 * 在以下情况下禁用分析：
 * - 测试环境（NODE_ENV === 'test'）
 * - 第三方云提供商（Bedrock/Vertex）
 * - 隐私级别为no-telemetry或essential-traffic
 */
export function isAnalyticsDisabled(): boolean {
  return (
    process.env.NODE_ENV === 'test' ||
    isEnvTruthy(process.env.CLAUDE_CODE_USE_BEDROCK) ||
    isEnvTruthy(process.env.CLAUDE_CODE_USE_VERTEX) ||
    isEnvTruthy(process.env.CLAUDE_CODE_USE_FOUNDRY) ||
    isTelemetryDisabled()
  )
}

/**
 * 检查是否应抑制反馈调查。
 *
 * 与isAnalyticsDisabled()不同，这不会阻止3P提供商
 * （Bedrock/Vertex/Foundry）。调查是一个本地UI提示，没有
 * 转录数据 — 企业客户通过OTEL捕获响应。
 */
export function isFeedbackSurveyDisabled(): boolean {
  return process.env.NODE_ENV === 'test' || isTelemetryDisabled()
}

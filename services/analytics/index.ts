/**
 * 分析服务 - 事件日志的公共API
 *
 * 此模块作为Claude CLI中分析事件的主要入口点。
 *
 * 设计：此模块无依赖项，以避免导入循环。
 * 事件被排队，直到在应用初始化期间调用attachAnalyticsSink()。
 * 接收器处理到Datadog和1P事件日志的路由。
 */

/**
 * 用于验证分析元数据不包含敏感数据的标记类型
 *
 * 此类型强制显式验证正在记录的字符串值
 * 不包含代码片段、文件路径或其他敏感信息。
 *
 * 使用：`myString as AnalyticsMetadata_I_VERIFIED_THIS_IS_NOT_CODE_OR_FILEPATHS`
 */
export type AnalyticsMetadata_I_VERIFIED_THIS_IS_NOT_CODE_OR_FILEPATHS = never

/**
 * 用于通过`_PROTO_*`有效载荷键路由到PII标记的proto列的值的标记类型。
 * 目标BQ列具有特权访问控制，因此未编辑的值是可接受的 — 与通用访问后端不同。
 *
 * sink.ts在Datadog扇出之前剥离`_PROTO_*`键；只有1P
 * 导出器（firstPartyEventLoggingExporter）看到它们并将它们提升到
 * 顶级proto字段。单个stripProtoFields调用保护所有非1P
 * 接收器 — 无需忘记每个接收器的过滤。
 *
 * 使用：`rawName as AnalyticsMetadata_I_VERIFIED_THIS_IS_PII_TAGGED`
 */
export type AnalyticsMetadata_I_VERIFIED_THIS_IS_PII_TAGGED = never

/**
 * 从用于通用访问存储的有效载荷中剥离`_PROTO_*`键。
 * 由以下使用：
 *   - sink.ts：在Datadog扇出之前（永远不会看到PII标记的值）
 *   - firstPartyEventLoggingExporter：在将已知的_PROTO_*键提升到proto字段后防御性剥离additional_metadata
 *     — 防止未来未识别的_PROTO_foo静默进入BQ JSON blob。
 *
 * 当不存在_PROTO_键时，返回未更改的输入（相同引用）。
 */
export function stripProtoFields<V>(
  metadata: Record<string, V>,
): Record<string, V> {
  let result: Record<string, V> | undefined
  for (const key in metadata) {
    if (key.startsWith('_PROTO_')) {
      if (result === undefined) {
        result = { ...metadata }
      }
      delete result[key]
    }
  }
  return result ?? metadata
}

// Internal type for logEvent metadata - different from the enriched EventMetadata in metadata.ts
type LogEventMetadata = { [key: string]: boolean | number | undefined }

type QueuedEvent = {
  eventName: string
  metadata: LogEventMetadata
  async: boolean
}

/**
 * 分析后端的接收器接口
 */
export type AnalyticsSink = {
  logEvent: (eventName: string, metadata: LogEventMetadata) => void
  logEventAsync: (
    eventName: string,
    metadata: LogEventMetadata,
  ) => Promise<void>
}

// Event queue for events logged before sink is attached
const eventQueue: QueuedEvent[] = []

// Sink - initialized during app startup
let sink: AnalyticsSink | null = null

/**
 * 附加将接收所有事件的分析接收器。
 * 排队的事件通过queueMicrotask异步排出，以避免
 * 增加启动路径的延迟。
 *
 * 幂等：如果已经附加了接收器，这是一个无操作。这允许
 * 从preAction钩子（用于子命令）和setup()（用于
 * 默认命令）调用，无需协调。
 */
export function attachAnalyticsSink(newSink: AnalyticsSink): void {
  if (sink !== null) {
    return
  }
  sink = newSink

  // Drain the queue asynchronously to avoid blocking startup
  if (eventQueue.length > 0) {
    const queuedEvents = [...eventQueue]
    eventQueue.length = 0

    // Log queue size for ants to help debug analytics initialization timing
    if (process.env.USER_TYPE === 'ant') {
      sink.logEvent('analytics_sink_attached', {
        queued_event_count: queuedEvents.length,
      })
    }

    queueMicrotask(() => {
      for (const event of queuedEvents) {
        if (event.async) {
          void sink!.logEventAsync(event.eventName, event.metadata)
        } else {
          sink!.logEvent(event.eventName, event.metadata)
        }
      }
    })
  }
}

/**
 * 向分析后端记录事件（同步）
 *
 * 事件可能基于'tengu_event_sampling_config'动态配置进行采样。
 * 采样时，sample_rate会添加到事件元数据中。
 *
 * 如果没有附加接收器，事件会被排队并在接收器附加时排出。
 */
export function logEvent(
  eventName: string,
  // 故意不使用字符串，除非AnalyticsMetadata_I_VERIFIED_THIS_IS_NOT_CODE_OR_FILEPATHS，
  // 以避免意外记录代码/文件路径
  metadata: LogEventMetadata,
): void {
  if (sink === null) {
    eventQueue.push({ eventName, metadata, async: false })
    return
  }
  sink.logEvent(eventName, metadata)
}

/**
 * 向分析后端记录事件（异步）
 *
 * 事件可能基于'tengu_event_sampling_config'动态配置进行采样。
 * 采样时，sample_rate会添加到事件元数据中。
 *
 * 如果没有附加接收器，事件会被排队并在接收器附加时排出。
 */
export async function logEventAsync(
  eventName: string,
  // 故意不使用字符串，以避免意外记录代码/文件路径
  metadata: LogEventMetadata,
): Promise<void> {
  if (sink === null) {
    eventQueue.push({ eventName, metadata, async: true })
    return
  }
  await sink.logEventAsync(eventName, metadata)
}

/**
 * Reset analytics state for testing purposes only.
 * @internal
 */
export function _resetForTesting(): void {
  sink = null
  eventQueue.length = 0
}

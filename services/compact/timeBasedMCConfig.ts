import { getFeatureValue_CACHED_MAY_BE_STALE } from '../analytics/growthbook.js'

/**
 * 基于时间的微压缩的GrowthBook配置。
 *
 * 当自上次主循环助手消息以来的间隔超过阈值时，触发内容清除微压缩 - 服务器端提示缓存
 * 几乎肯定已过期，因此无论如何都会重写完整前缀。
 * 在请求前清除旧的工具结果会缩小重写的内容。
 *
 * 在API调用之前运行（在microcompactMessages中，callModel的上游）
 * 因此缩小的提示是实际发送的内容。在第一次未命中后运行
 * 只会帮助后续轮次。
 *
 * 仅主线程 - 子代理的生命周期较短，其中基于间隔的驱逐
 * 不适用。
 */
export type TimeBasedMCConfig = {
  /** 主开关。当为false时，基于时间的微压缩是无操作的。 */
  enabled: boolean
  /** 当（现在 - 最后一个助手时间戳）超过这么多分钟时触发。
   *  60是安全的选择：服务器的1小时缓存TTL保证已过期
   *  对所有用户，所以我们永远不会强制发生不会发生的未命中。 */
  gapThresholdMinutes: number
  /** 保留这么多最近的可压缩工具结果。
   *  当设置时，优先于任何默认值；较旧的结果会被清除。 */
  keepRecent: number
}

const TIME_BASED_MC_CONFIG_DEFAULTS: TimeBasedMCConfig = {
  enabled: false,
  gapThresholdMinutes: 60,
  keepRecent: 5,
}

export function getTimeBasedMCConfig(): TimeBasedMCConfig {
  // 提升 GB 读取，使曝光在每个评估路径上都触发，而不仅仅是当
  // 调用者的其他条件（querySource、messages.length）通过时。
  return getFeatureValue_CACHED_MAY_BE_STALE<TimeBasedMCConfig>(
    'tengu_slate_heron',
    TIME_BASED_MC_CONFIG_DEFAULTS,
  )
}

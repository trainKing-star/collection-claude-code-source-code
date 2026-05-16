import { getDynamicConfig_CACHED_MAY_BE_STALE } from './growthbook.js'

// Mangled name: per-sink analytics killswitch
const SINK_KILLSWITCH_CONFIG_NAME = 'tengu_frond_boric'

export type SinkName = 'datadog' | 'firstParty'

/**
 * 禁用单个分析接收器的 GrowthBook JSON 配置。
 * 形状：{ datadog?: boolean, firstParty?: boolean }
 * 键值为 true 会停止对该接收器的所有调度。
 * 默认 {}（无任何被禁用）。故障开放：缺失/格式错误的配置 = 接收器保持开启。
 *
 * 注意：绝不能在 is1PEventLoggingEnabled() 内部调用 -
 * growthbook.ts:isGrowthBookEnabled() 会调用它，因此在此处查找会导致递归。
 * 而是在每个事件调度站点调用。
 */
export function isSinkKilled(sink: SinkName): boolean {
  const config = getDynamicConfig_CACHED_MAY_BE_STALE<
    Partial<Record<SinkName, boolean>>
  >(SINK_KILLSWITCH_CONFIG_NAME, {})
  // getFeatureValue_CACHED_MAY_BE_STALE guards on `!== undefined`, so a
  // cached JSON null leaks through instead of falling back to {}.
  return config?.[sink] === true
}

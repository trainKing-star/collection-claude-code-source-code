import { z } from 'zod/v4'
import { getFeatureValue_CACHED_WITH_REFRESH } from '../services/analytics/growthbook.js'
import { lazySchema } from '../utils/lazySchema.js'
import {
  DEFAULT_POLL_CONFIG,
  type PollIntervalConfig,
} from './pollConfigDefaults.js'

// .min(100) 在寻找工作的间隔上恢复了旧的 Math.max(..., 100)
// 防御深度下限，防止 GrowthBook 值输入错误。与钳制不同，
// Zod 在违反时拒绝整个对象 — 一个有坏字段的配置会完全回退到
// DEFAULT_POLL_CONFIG，而不是被部分信任。
//
// at_capacity 间隔使用 0 或 ≥100 的细化：0 表示"禁用"
//（仅心跳模式），≥100 是防止输入错误的下限。值 1–99 被拒绝，
// 以避免单位混淆（运维认为是秒，输入 10）导致每 10ms 轮询一次
// VerifyEnvironmentSecretAuth 数据库路径。
//
// 对象级别的细化要求至少启用一种 at-capacity 存活机制：
// 心跳或相关的轮询间隔。没有这个，hb=0, atCapMs=0 的漂移配置
//（运维禁用心跳而不恢复 at_capacity）会通过每个节流站点而不睡眠 —
// 以 HTTP 往返速度 tight-looping /poll。
const zeroOrAtLeast100 = {
  message: 'must be 0 (disabled) or ≥100ms',
}
const pollIntervalConfigSchema = lazySchema(() =>
  z
    .object({
      poll_interval_ms_not_at_capacity: z.number().int().min(100),
      // 0 = 无 at-capacity 轮询。独立于心跳 — 两者都可以
      // 启用（心跳运行，定期中断以轮询）。
      poll_interval_ms_at_capacity: z
        .number()
        .int()
        .refine(v => v === 0 || v >= 100, zeroOrAtLeast100),
      // 0 = 禁用；正值 = 在 at capacity 时以此间隔进行心跳。
      // 与 at-capacity 轮询并行运行，而不是替代它。
      // 命名为 non_exclusive 以区别于旧的 heartbeat_interval_ms
      //（#22145 之前的客户端中的二选一语义）。.default(0) 以便
      // 没有此字段的现有 GrowthBook 配置能够成功解析。
      non_exclusive_heartbeat_interval_ms: z.number().int().min(0).default(0),
      // 多会话（bridgeMain.ts）间隔。默认值匹配单会话值，
      // 以便没有这些字段的现有配置保持当前行为。
      multisession_poll_interval_ms_not_at_capacity: z
        .number()
        .int()
        .min(100)
        .default(
          DEFAULT_POLL_CONFIG.multisession_poll_interval_ms_not_at_capacity,
        ),
      multisession_poll_interval_ms_partial_capacity: z
        .number()
        .int()
        .min(100)
        .default(
          DEFAULT_POLL_CONFIG.multisession_poll_interval_ms_partial_capacity,
        ),
      multisession_poll_interval_ms_at_capacity: z
        .number()
        .int()
        .refine(v => v === 0 || v >= 100, zeroOrAtLeast100)
        .default(DEFAULT_POLL_CONFIG.multisession_poll_interval_ms_at_capacity),
      // .min(1) 匹配服务器的 ge=1 约束（work_v1.py:230）。
      reclaim_older_than_ms: z.number().int().min(1).default(5000),
      session_keepalive_interval_v2_ms: z
        .number()
        .int()
        .min(0)
        .default(120_000),
    })
    .refine(
      cfg =>
        cfg.non_exclusive_heartbeat_interval_ms > 0 ||
        cfg.poll_interval_ms_at_capacity > 0,
      {
        message:
          'at-capacity liveness requires non_exclusive_heartbeat_interval_ms > 0 or poll_interval_ms_at_capacity > 0',
      },
    )
    .refine(
      cfg =>
        cfg.non_exclusive_heartbeat_interval_ms > 0 ||
        cfg.multisession_poll_interval_ms_at_capacity > 0,
      {
        message:
          'at-capacity liveness requires non_exclusive_heartbeat_interval_ms > 0 or multisession_poll_interval_ms_at_capacity > 0',
      },
    ),
)

/**
 * 从 GrowthBook 获取桥接轮询间隔配置，刷新窗口为 5 分钟。
 * 根据 schema 验证服务的 JSON；如果标志不存在、格式错误或部分指定，则回退到默认值。
 *
 * 由 bridgeMain.ts（独立）和 replBridge.ts（REPL）共享，以便运维
 * 可以通过一次配置推送调整整个集群的轮询率。
 */
export function getPollIntervalConfig(): PollIntervalConfig {
  const raw = getFeatureValue_CACHED_WITH_REFRESH<unknown>(
    'tengu_bridge_poll_interval_config',
    DEFAULT_POLL_CONFIG,
    5 * 60 * 1000,
  )
  const parsed = pollIntervalConfigSchema().safeParse(raw)
  return parsed.success ? parsed.data : DEFAULT_POLL_CONFIG
}

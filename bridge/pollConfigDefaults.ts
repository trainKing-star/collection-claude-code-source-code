/**
 * 桥接轮询间隔默认值。从 pollConfig.ts 中提取，以便不需要实时 GrowthBook 调优的调用者
 *（通过 Agent SDK 的守护进程）可以避免 growthbook.ts → config.ts → file.ts → sessionStorage.ts → commands.ts
 * 的传递依赖链。
 */

/**
 * 积极寻找工作时的轮询间隔（无传输 / 低于 maxSessions）。
 * 控制初始工作获取时用户可见的 "连接中…" 延迟和
 * 服务器重新调度工作项后的恢复速度。
 */
const POLL_INTERVAL_MS_NOT_AT_CAPACITY = 2000

/**
 * 传输连接时的轮询间隔。独立于心跳运行 — 当两者都启用时，
 * 心跳循环会在此间隔中断以轮询。设置为 0 以完全禁用 at-capacity 轮询。
 *
 * 限制此值的服务器端约束：
 * - BRIDGE_LAST_POLL_TTL = 4 小时（Redis 键过期 → 环境自动归档）
 * - max_poll_stale_seconds = 24 小时（会话创建健康门，当前已禁用）
 *
 * 10 分钟在 Redis TTL 上提供 24 倍的余量，同时仍能在一个轮询周期内
 * 接收服务器启动的令牌轮换重新调度。
 * 传输在临时 WS 故障时内部自动重连 10 分钟，因此轮询不是恢复路径 —
 * 它严格是一个存活信号加上永久关闭的后备。
 */
const POLL_INTERVAL_MS_AT_CAPACITY = 600_000

/**
 * 多会话桥接（bridgeMain.ts）轮询间隔。默认值匹配单会话值，
 * 以便没有这些字段的现有 GrowthBook 配置保持当前行为。
 * 运维可以通过 tengu_bridge_poll_interval_config GB 标志独立调整这些值。
 */
const MULTISESSION_POLL_INTERVAL_MS_NOT_AT_CAPACITY =
  POLL_INTERVAL_MS_NOT_AT_CAPACITY
const MULTISESSION_POLL_INTERVAL_MS_PARTIAL_CAPACITY =
  POLL_INTERVAL_MS_NOT_AT_CAPACITY
const MULTISESSION_POLL_INTERVAL_MS_AT_CAPACITY = POLL_INTERVAL_MS_AT_CAPACITY

export type PollIntervalConfig = {
  poll_interval_ms_not_at_capacity: number
  poll_interval_ms_at_capacity: number
  non_exclusive_heartbeat_interval_ms: number
  multisession_poll_interval_ms_not_at_capacity: number
  multisession_poll_interval_ms_partial_capacity: number
  multisession_poll_interval_ms_at_capacity: number
  reclaim_older_than_ms: number
  session_keepalive_interval_v2_ms: number
}

export const DEFAULT_POLL_CONFIG: PollIntervalConfig = {
  poll_interval_ms_not_at_capacity: POLL_INTERVAL_MS_NOT_AT_CAPACITY,
  poll_interval_ms_at_capacity: POLL_INTERVAL_MS_AT_CAPACITY,
  // 0 = 禁用。当 > 0 时，at-capacity 循环以此间隔发送每个工作项的心跳。
  // 独立于 poll_interval_ms_at_capacity — 两者都可以运行（心跳定期让位于轮询）。
  // 60 秒在服务器 300 秒心跳 TTL 下提供 5 倍的余量。命名为 non_exclusive 以区别于
  // 旧的 heartbeat_interval_ms 字段（#22145 之前的客户端中的二选一语义 — 心跳抑制轮询）。
  // 旧客户端忽略此键；运维可以在推出期间设置两个字段。
  non_exclusive_heartbeat_interval_ms: 0,
  multisession_poll_interval_ms_not_at_capacity:
    MULTISESSION_POLL_INTERVAL_MS_NOT_AT_CAPACITY,
  multisession_poll_interval_ms_partial_capacity:
    MULTISESSION_POLL_INTERVAL_MS_PARTIAL_CAPACITY,
  multisession_poll_interval_ms_at_capacity:
    MULTISESSION_POLL_INTERVAL_MS_AT_CAPACITY,
  // 轮询查询参数：回收早于此时间的未确认工作项。
  // 匹配服务器的 DEFAULT_RECLAIM_OLDER_THAN_MS（work_service.py:24）。
  // 启用在 JWT 过期后拾取陈旧待处理的工作，当先前的确认失败是因为 session_ingress_token 已经过期时。
  reclaim_older_than_ms: 5000,
  // 0 = 禁用。当 > 0 时，以此间隔向 session-ingress 推送一个静默的 {type:'keep_alive'} 帧，
  // 以便上游代理不会垃圾回收空闲的远程控制会话。默认值为 2 分钟。
  // _v2：仅桥接门控（v2 之前的客户端读取旧键，新客户端忽略它）。
  session_keepalive_interval_v2_ms: 120_000,
}

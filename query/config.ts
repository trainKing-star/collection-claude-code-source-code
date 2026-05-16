import { getSessionId } from '../bootstrap/state.js'
import { checkStatsigFeatureGate_CACHED_MAY_BE_STALE } from '../services/analytics/growthbook.js'
import type { SessionId } from '../types/ids.js'
import { isEnvTruthy } from '../utils/envUtils.js'

// -- config

// 在query()入口处快照一次的不可变值。将这些与
// 每次迭代的State结构体和可变的ToolUseContext分离，使未来
// step()提取变得可行 — 纯reducer可以接受(state, event, config)
// 其中config是纯数据。
//
// 有意排除feature()门 — 这些是树摇边界
// 并且必须在受保护的块中保持内联以进行死代码消除。
export type QueryConfig = {
  sessionId: SessionId

  // 运行时门（env/statsig）。不是feature()门 — 见上文。
  gates: {
    // Statsig — CACHED_MAY_BE_STALE已经承认过时，因此快照
    // 每次query()调用保持在现有合同范围内。
    streamingToolExecution: boolean
    emitToolUseSummaries: boolean
    isAnt: boolean
    fastModeEnabled: boolean
  }
}

export function buildQueryConfig(): QueryConfig {
  return {
    sessionId: getSessionId(),
    gates: {
      streamingToolExecution: checkStatsigFeatureGate_CACHED_MAY_BE_STALE(
        'tengu_streaming_tool_execution2',
      ),
      emitToolUseSummaries: isEnvTruthy(
        process.env.CLAUDE_CODE_EMIT_TOOL_USE_SUMMARIES,
      ),
      isAnt: process.env.USER_TYPE === 'ant',
      // 从fastMode.ts内联，以避免将其重模块图
      // （axios, settings, auth, model, oauth, config）拉入
      // 以前未加载它的测试分片 — 改变初始化顺序并破坏不相关的测试。
      fastModeEnabled: !isEnvTruthy(process.env.CLAUDE_CODE_DISABLE_FAST_MODE),
    },
  }
}

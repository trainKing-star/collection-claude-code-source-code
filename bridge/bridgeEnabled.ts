import { feature } from 'bun:bundle'
import {
  checkGate_CACHED_OR_BLOCKING,
  getDynamicConfig_CACHED_MAY_BE_STALE,
  getFeatureValue_CACHED_MAY_BE_STALE,
} from '../services/analytics/growthbook.js'
// 命名空间导入打破了 bridgeEnabled → auth → config → bridgeEnabled 的循环依赖 —
// authModule.foo 是一个动态绑定，因此当下面的辅助函数调用它时，auth.js 已经完全加载。
// 以前使用 require() 实现相同的延迟加载，但 require() 会命中 CJS 缓存，
// 在 mock.module() 后与 ESM 命名空间不一致（daemon/auth.test.ts），导致 spyOn 失败。
import * as authModule from '../utils/auth.js'
import { isEnvTruthy } from '../utils/envUtils.js'
import { lt } from '../utils/semver.js'

/**
 * 桥接模式权限的运行时检查。
 *
 * 远程控制需要 claude.ai 订阅（桥接使用 claude.ai OAuth 令牌向 CCR 认证）。
 * isClaudeAISubscriber() 排除了 Bedrock/Vertex/Foundry、apiKeyHelper/网关部署、
 * 环境变量 API 密钥和控制台 API 登录 — 这些都没有 CCR 需要的 OAuth 令牌。
 * 参见 github.com/deshaw/anthropic-issues/issues/24。
 *
 * `feature('BRIDGE_MODE')` 守卫确保 GrowthBook 字符串字面量
 * 仅在构建时启用桥接模式时被引用。
 */
export function isBridgeEnabled(): boolean {
  // Positive ternary pattern — see docs/feature-gating.md.
  // Negative pattern (if (!feature(...)) return) does not eliminate
  // inline string literals from external builds.
  return feature('BRIDGE_MODE')
    ? isClaudeAISubscriber() &&
        getFeatureValue_CACHED_MAY_BE_STALE('tengu_ccr_bridge', false)
    : false
}

/**
 * 远程控制的阻塞式权限检查。
 *
 * 立即返回缓存的 `true`（快速路径）。如果磁盘缓存为
 * `false` 或缺失，等待 GrowthBook 初始化并获取最新的
 * 服务器值（慢速路径，最多约 5 秒），然后写入磁盘。
 *
 * 在过时的 `false` 会不公平地阻止访问的权限门控处使用。
 * 对于面向用户的错误路径，优先使用 `getBridgeDisabledReason()`，
 * 它提供具体的诊断信息。对于渲染体 UI 可见性检查，
 * 改用 `isBridgeEnabled()`。
 */
export async function isBridgeEnabledBlocking(): Promise<boolean> {
  return feature('BRIDGE_MODE')
    ? isClaudeAISubscriber() &&
        (await checkGate_CACHED_OR_BLOCKING('tengu_ccr_bridge'))
    : false
}

/**
 * 远程控制不可用的诊断消息，如果启用则为 null。
 * 当你需要向用户显示可操作的错误时，调用此函数而不是
 * 单独的 `isBridgeEnabledBlocking()` 检查。
 *
 * GrowthBook 门控以 organizationUUID 为目标，该 ID 来自
 * config.oauthAccount — 在登录期间由 /api/oauth/profile 填充。
 * 该端点需要 user:profile 作用域。没有此作用域的令牌
 * （setup-token、CLAUDE_CODE_OAUTH_TOKEN 环境变量或
 * 作用域扩展前的登录）会使 oauthAccount 保持未填充状态，
 * 因此门控回退到 false，用户会看到一个无提示的 "未启用"
 * 消息，没有提示重新登录可以解决问题。参见 CC-1165 / gh-33105。
 */
export async function getBridgeDisabledReason(): Promise<string | null> {
  if (feature('BRIDGE_MODE')) {
    if (!isClaudeAISubscriber()) {
      return '远程控制需要 claude.ai 订阅。运行 `claude auth login` 以使用您的 claude.ai 账户登录。'
    }
    if (!hasProfileScope()) {
      return '远程控制需要完整作用域的登录令牌。长期令牌（来自 `claude setup-token` 或 CLAUDE_CODE_OAUTH_TOKEN）出于安全原因仅限于推理功能。运行 `claude auth login` 以使用远程控制。'
    }
    if (!getOauthAccountInfo()?.organizationUuid) {
      return '无法确定您的组织是否有资格使用远程控制。运行 `claude auth login` 以刷新您的账户信息。'
    }
    if (!(await checkGate_CACHED_OR_BLOCKING('tengu_ccr_bridge'))) {
      return '远程控制尚未为您的账户启用。'
    }
    return null
  }
  return '此构建版本不提供远程控制功能。'
}

// try/catch: main.tsx:5698 calls isBridgeEnabled() while defining the Commander
// program, before enableConfigs() runs. isClaudeAISubscriber() → getGlobalConfig()
// throws "Config accessed before allowed" there. Pre-config, no OAuth token can
// exist anyway — false is correct. Same swallow getFeatureValue_CACHED_MAY_BE_STALE
// already does at growthbook.ts:775-780.
function isClaudeAISubscriber(): boolean {
  try {
    return authModule.isClaudeAISubscriber()
  } catch {
    return false
  }
}
function hasProfileScope(): boolean {
  try {
    return authModule.hasProfileScope()
  } catch {
    return false
  }
}
function getOauthAccountInfo(): ReturnType<
  typeof authModule.getOauthAccountInfo
> {
  try {
    return authModule.getOauthAccountInfo()
  } catch {
    return undefined
  }
}

/**
 * Runtime check for the env-less (v2) REPL bridge path.
 * Returns true when the GrowthBook flag `tengu_bridge_repl_v2` is enabled.
 *
 * This gates which implementation initReplBridge uses — NOT whether bridge
 * is available at all (see isBridgeEnabled above). Daemon/print paths stay
 * on the env-based implementation regardless of this gate.
 */
export function isEnvLessBridgeEnabled(): boolean {
  return feature('BRIDGE_MODE')
    ? getFeatureValue_CACHED_MAY_BE_STALE('tengu_bridge_repl_v2', false)
    : false
}

/**
 * Kill-switch for the `cse_*` → `session_*` client-side retag shim.
 *
 * The shim exists because compat/convert.go:27 validates TagSession and the
 * claude.ai frontend routes on `session_*`, while v2 worker endpoints hand out
 * `cse_*`. Once the server tags by environment_kind and the frontend accepts
 * `cse_*` directly, flip this to false to make toCompatSessionId a no-op.
 * Defaults to true — the shim stays active until explicitly disabled.
 */
export function isCseShimEnabled(): boolean {
  return feature('BRIDGE_MODE')
    ? getFeatureValue_CACHED_MAY_BE_STALE(
        'tengu_bridge_repl_v2_cse_shim_enabled',
        true,
      )
    : true
}

/**
 * Returns an error message if the current CLI version is below the
 * minimum required for the v1 (env-based) Remote Control path, or null if the
 * version is fine. The v2 (env-less) path uses checkEnvLessBridgeMinVersion()
 * in envLessBridgeConfig.ts instead — the two implementations have independent
 * version floors.
 *
 * Uses cached (non-blocking) GrowthBook config. If GrowthBook hasn't
 * loaded yet, the default '0.0.0' means the check passes — a safe fallback.
 */
export function checkBridgeMinVersion(): string | null {
  // Positive pattern — see docs/feature-gating.md.
  // Negative pattern (if (!feature(...)) return) does not eliminate
  // inline string literals from external builds.
  if (feature('BRIDGE_MODE')) {
    const config = getDynamicConfig_CACHED_MAY_BE_STALE<{
      minVersion: string
    }>('tengu_bridge_min_version', { minVersion: '0.0.0' })
    if (config.minVersion && lt(MACRO.VERSION, config.minVersion)) {
      return `Your version of Claude Code (${MACRO.VERSION}) is too old for Remote Control.\nVersion ${config.minVersion} or higher is required. Run \`claude update\` to update.`
    }
  }
  return null
}

/**
 * Default for remoteControlAtStartup when the user hasn't explicitly set it.
 * When the CCR_AUTO_CONNECT build flag is present (ant-only) and the
 * tengu_cobalt_harbor GrowthBook gate is on, all sessions connect to CCR by
 * default — the user can still opt out by setting remoteControlAtStartup=false
 * in config (explicit settings always win over this default).
 *
 * Defined here rather than in config.ts to avoid a direct
 * config.ts → growthbook.ts import cycle (growthbook.ts → user.ts → config.ts).
 */
export function getCcrAutoConnectDefault(): boolean {
  return feature('CCR_AUTO_CONNECT')
    ? getFeatureValue_CACHED_MAY_BE_STALE('tengu_cobalt_harbor', false)
    : false
}

/**
 * Opt-in CCR mirror mode — every local session spawns an outbound-only
 * Remote Control session that receives forwarded events. Separate from
 * getCcrAutoConnectDefault (bidirectional Remote Control). Env var wins for
 * local opt-in; GrowthBook controls rollout.
 */
export function isCcrMirrorEnabled(): boolean {
  return feature('CCR_MIRROR')
    ? isEnvTruthy(process.env.CLAUDE_CODE_CCR_MIRROR) ||
        getFeatureValue_CACHED_MAY_BE_STALE('tengu_ccr_mirror', false)
    : false
}

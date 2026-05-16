import { profileCheckpoint } from '../utils/startupProfiler.js'
import '../bootstrap/state.js'
import '../utils/config.js'
import type { Attributes, MetricOptions } from '@opentelemetry/api'
import memoize from 'lodash-es/memoize.js'
import { getIsNonInteractiveSession } from 'src/bootstrap/state.js'
import type { AttributedCounter } from '../bootstrap/state.js'
import { getSessionCounter, setMeter } from '../bootstrap/state.js'
import { shutdownLspServerManager } from '../services/lsp/manager.js'
import { populateOAuthAccountInfoIfNeeded } from '../services/oauth/client.js'
import {
  initializePolicyLimitsLoadingPromise,
  isPolicyLimitsEligible,
} from '../services/policyLimits/index.js'
import {
  initializeRemoteManagedSettingsLoadingPromise,
  isEligibleForRemoteManagedSettings,
  waitForRemoteManagedSettingsToLoad,
} from '../services/remoteManagedSettings/index.js'
import { preconnectAnthropicApi } from '../utils/apiPreconnect.js'
import { applyExtraCACertsFromConfig } from '../utils/caCertsConfig.js'
import { registerCleanup } from '../utils/cleanupRegistry.js'
import { enableConfigs, recordFirstStartTime } from '../utils/config.js'
import { logForDebugging } from '../utils/debug.js'
import { detectCurrentRepository } from '../utils/detectRepository.js'
import { logForDiagnosticsNoPII } from '../utils/diagLogs.js'
import { initJetBrainsDetection } from '../utils/envDynamic.js'
import { isEnvTruthy } from '../utils/envUtils.js'
import { ConfigParseError, errorMessage } from '../utils/errors.js'
// showInvalidConfigDialog在错误路径中动态导入，以避免在初始化时加载React
import {
  gracefulShutdownSync,
  setupGracefulShutdown,
} from '../utils/gracefulShutdown.js'
import {
  applyConfigEnvironmentVariables,
  applySafeConfigEnvironmentVariables,
} from '../utils/managedEnv.js'
import { configureGlobalMTLS } from '../utils/mtls.js'
import {
  ensureScratchpadDir,
  isScratchpadEnabled,
} from '../utils/permissions/filesystem.js'
// initializeTelemetry通过setMeterState()中的import()延迟加载，以推迟
// ~400KB的OpenTelemetry + protobuf模块，直到遥测实际初始化。
// gRPC导出器（通过@grpc/grpc-js约700KB）在instrumentation.ts中进一步延迟加载。
import { configureGlobalAgents } from '../utils/proxy.js'
import { isBetaTracingEnabled } from '../utils/telemetry/betaSessionTracing.js'
import { getTelemetryAttributes } from '../utils/telemetryAttributes.js'
import { setShellIfWindows } from '../utils/windowsPaths.js'

// initialize1PEventLogging动态导入以推迟OpenTelemetry sdk-logs/resources

// 跟踪遥测是否已初始化，以防止重复初始化
let telemetryInitialized = false

export const init = memoize(async (): Promise<void> => {
  const initStartTime = Date.now()
  logForDiagnosticsNoPII('info', 'init_started')
  profileCheckpoint('init_function_start')

  // 验证配置是否有效并启用配置系统
  try {
    const configsStart = Date.now()
    enableConfigs()
    logForDiagnosticsNoPII('info', 'init_configs_enabled', {
      duration_ms: Date.now() - configsStart,
    })
    profileCheckpoint('init_configs_enabled')

    // 在信任对话框之前仅应用安全的环境变量
    // 完整的环境变量在建立信任后应用
    const envVarsStart = Date.now()
    applySafeConfigEnvironmentVariables()

    // 尽早将settings.json中的NODE_EXTRA_CA_CERTS应用到process.env，
    // 在任何TLS连接之前。Bun在启动时通过BoringSSL缓存TLS证书存储，
    // 因此这必须在第一次TLS握手之前发生。
    applyExtraCACertsFromConfig()

    logForDiagnosticsNoPII('info', 'init_safe_env_vars_applied', {
      duration_ms: Date.now() - envVarsStart,
    })
    profileCheckpoint('init_safe_env_vars_applied')

    // 确保在退出时刷新所有内容
    setupGracefulShutdown()
    profileCheckpoint('init_after_graceful_shutdown')

    // 初始化1P事件日志（无安全隐患，但延迟以避免
    // 在启动时加载OpenTelemetry sdk-logs）。growthbook.js此时已经在
    // 模块缓存中（firstPartyEventLogger导入它），因此第二次
    // 动态导入不会增加加载成本。
    void Promise.all([
      import('../services/analytics/firstPartyEventLogger.js'),
      import('../services/analytics/growthbook.js'),
    ]).then(([fp, gb]) => {
      fp.initialize1PEventLogging()
      // 如果tengu_1p_event_batch_config在会话中途更改，则重建日志记录提供程序。
      // 变更检测（isEqual）在处理程序内部，因此未更改的刷新是无操作的。
      gb.onGrowthBookRefresh(() => {
        void fp.reinitialize1PEventLoggingIfConfigChanged()
      })
    })
    profileCheckpoint('init_after_1p_event_logging')

    // 如果OAuth账户信息尚未在配置中缓存，则填充它。这是必要的，因为
    // 通过VSCode扩展登录时，OAuth账户信息可能未被填充。
    void populateOAuthAccountInfoIfNeeded()
    profileCheckpoint('init_after_oauth_populate')

    // 异步初始化JetBrains IDE检测（填充缓存以供后续同步访问）
    void initJetBrainsDetection()
    profileCheckpoint('init_after_jetbrains_detection')

    // 异步检测GitHub存储库（填充缓存以用于gitDiff PR链接）
    void detectCurrentRepository()

    // 尽早初始化加载承诺，以便其他系统（如插件钩子）
    // 可以等待远程设置加载。该承诺包含一个超时，以防止
    // 如果loadRemoteManagedSettings()从未被调用（例如，Agent SDK测试）时发生死锁。
    if (isEligibleForRemoteManagedSettings()) {
      initializeRemoteManagedSettingsLoadingPromise()
    }
    if (isPolicyLimitsEligible()) {
      initializePolicyLimitsLoadingPromise()
    }
    profileCheckpoint('init_after_remote_settings_check')

    // 记录首次启动时间
    recordFirstStartTime()

    // 配置全局mTLS设置
    const mtlsStart = Date.now()
    logForDebugging('[init] configureGlobalMTLS starting')
    configureGlobalMTLS()
    logForDiagnosticsNoPII('info', 'init_mtls_configured', {
      duration_ms: Date.now() - mtlsStart,
    })
    logForDebugging('[init] configureGlobalMTLS complete')

    // 配置全局HTTP代理（代理和/或mTLS）
    const proxyStart = Date.now()
    logForDebugging('[init] configureGlobalAgents starting')
    configureGlobalAgents()
    logForDiagnosticsNoPII('info', 'init_proxy_configured', {
      duration_ms: Date.now() - proxyStart,
    })
    logForDebugging('[init] configureGlobalAgents complete')
    profileCheckpoint('init_network_configured')

    // 预连接到Anthropic API — 与API请求前约100ms的操作处理程序工作
    // 重叠TCP+TLS握手（约100-200ms）。在CA证书+代理配置之后，
    // 以便预热的连接使用正确的传输。即发即忘；对于代理/mTLS/unix/云提供商
    // 跳过，因为SDK的调度器不会重用全局池。
    preconnectAnthropicApi()

    // CCR upstreamproxy：启动本地CONNECT中继，以便代理子进程
    // 可以通过凭据注入访问组织配置的上游。由CLAUDE_CODE_REMOTE + GrowthBook控制；
    // 任何错误时都失败开放。延迟导入，以便非CCR启动不会支付模块加载成本。
    // getUpstreamProxyEnv函数已在subprocessEnv.ts中注册，因此子进程生成可以
    // 注入代理变量，而无需静态导入upstreamproxy模块。
    if (isEnvTruthy(process.env.CLAUDE_CODE_REMOTE)) {
      try {
        const { initUpstreamProxy, getUpstreamProxyEnv } = await import(
          '../upstreamproxy/upstreamproxy.js'
        )
        const { registerUpstreamProxyEnvFn } = await import(
          '../utils/subprocessEnv.js'
        )
        registerUpstreamProxyEnvFn(getUpstreamProxyEnv)
        await initUpstreamProxy()
      } catch (err) {
        logForDebugging(
          `[init] upstreamproxy init failed: ${err instanceof Error ? err.message : String(err)}; continuing without proxy`,
          { level: 'warn' },
        )
      }
    }

    // 如有需要，设置git-bash
    setShellIfWindows()

    // 注册LSP管理器清理（初始化在main.tsx中处理--plugin-dir后发生）
    registerCleanup(shutdownLspServerManager)

    // gh-32730：由子代理（或没有显式TeamDelete的主代理）创建的团队
    // 永远留在磁盘上。为本次会话创建的所有团队注册清理。
    // 延迟导入：swarm代码在功能门控后面，大多数会话从不创建团队。
    registerCleanup(async () => {
      const { cleanupSessionTeams } = await import(
        '../utils/swarm/teamHelpers.js'
      )
      await cleanupSessionTeams()
    })

    // 如果启用，则初始化scratchpad目录
    if (isScratchpadEnabled()) {
      const scratchpadStart = Date.now()
      await ensureScratchpadDir()
      logForDiagnosticsNoPII('info', 'init_scratchpad_created', {
        duration_ms: Date.now() - scratchpadStart,
      })
    }

    logForDiagnosticsNoPII('info', 'init_completed', {
      duration_ms: Date.now() - initStartTime,
    })
    profileCheckpoint('init_function_end')
  } catch (error) {
    if (error instanceof ConfigParseError) {
      // 当无法安全渲染时，跳过交互式Ink对话框。
      // 该对话框会破坏JSON消费者（例如，桌面市场插件
      // 管理器在VM沙箱中运行`plugin marketplace list --json`）。
      if (getIsNonInteractiveSession()) {
        process.stderr.write(
          `Configuration error in ${error.filePath}: ${error.message}\n`,
        )
        gracefulShutdownSync(1)
        return
      }

      // 显示带有错误对象的无效配置对话框并等待其完成
      return import('../components/InvalidConfigDialog.js').then(m =>
        m.showInvalidConfigDialog({ error }),
      )
      // 对话框本身处理process.exit，因此我们不需要在这里进行额外的清理
    } else {
      // 对于非配置错误，重新抛出它们
      throw error
    }
  }
})

/**
 * 在授予信任后初始化遥测。
 * 对于符合远程设置条件的用户，等待设置加载（非阻塞），
 * 然后在初始化遥测之前重新应用环境变量（包括远程设置）。
 * 对于不符合条件的用户，立即初始化遥测。
 * 这应该只在信任对话框被接受后调用一次。
 */
export function initializeTelemetryAfterTrust(): void {
  if (isEligibleForRemoteManagedSettings()) {
    // 对于启用beta跟踪的SDK/无头模式，首先急切初始化
    // 以确保在第一个查询运行之前跟踪器已准备就绪。
    // 下面的异步路径仍会运行，但doInitializeTelemetry()会防止重复初始化。
    if (getIsNonInteractiveSession() && isBetaTracingEnabled()) {
      void doInitializeTelemetry().catch(error => {
        logForDebugging(
          `[3P telemetry] Eager telemetry init failed (beta tracing): ${errorMessage(error)}`,
          { level: 'error' },
        )
      })
    }
    logForDebugging(
      '[3P telemetry] Waiting for remote managed settings before telemetry init',
    )
    void waitForRemoteManagedSettingsToLoad()
      .then(async () => {
        logForDebugging(
          '[3P telemetry] Remote managed settings loaded, initializing telemetry',
        )
        // Re-apply env vars to pick up remote settings before initializing telemetry.
        applyConfigEnvironmentVariables()
        await doInitializeTelemetry()
      })
      .catch(error => {
        logForDebugging(
          `[3P telemetry] Telemetry init failed (remote settings path): ${errorMessage(error)}`,
          { level: 'error' },
        )
      })
  } else {
    void doInitializeTelemetry().catch(error => {
      logForDebugging(
        `[3P telemetry] Telemetry init failed: ${errorMessage(error)}`,
        { level: 'error' },
      )
    })
  }
}

async function doInitializeTelemetry(): Promise<void> {
  if (telemetryInitialized) {
    // 已经初始化，无需操作
    return
  }

  // 在初始化前设置标志以防止重复初始化
  telemetryInitialized = true
  try {
    await setMeterState()
  } catch (error) {
    // 失败时重置标志，以便后续调用可以重试
    telemetryInitialized = false
    throw error
  }
}

async function setMeterState(): Promise<void> {
  // 延迟加载instrumentation以推迟~400KB的OpenTelemetry + protobuf
  const { initializeTelemetry } = await import(
    '../utils/telemetry/instrumentation.js'
  )
  // 初始化客户OTLP遥测（指标、日志、跟踪）
  const meter = await initializeTelemetry()
  if (meter) {
    // 创建带属性计数器的工厂函数
    const createAttributedCounter = (
      name: string,
      options: MetricOptions,
    ): AttributedCounter => {
      const counter = meter?.createCounter(name, options)

      return {
        add(value: number, additionalAttributes: Attributes = {}) {
          // 始终获取新鲜的遥测属性以确保它们是最新的
          const currentAttributes = getTelemetryAttributes()
          const mergedAttributes = {
            ...currentAttributes,
            ...additionalAttributes,
          }
          counter?.add(value, mergedAttributes)
        },
      }
    }

    setMeter(meter, createAttributedCounter)

    // 在此处增加会话计数器，因为启动遥测路径
    // 在这个异步初始化完成之前运行，所以计数器
    // 在那里会是null。
    getSessionCounter()?.add(1)
  }
}

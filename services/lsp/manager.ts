import { logForDebugging } from '../../utils/debug.js'
import { isBareMode } from '../../utils/envUtils.js'
import { errorMessage } from '../../utils/errors.js'
import { logError } from '../../utils/log.js'
import {
  createLSPServerManager,
  type LSPServerManager,
} from './LSPServerManager.js'
import { registerLSPNotificationHandlers } from './passiveFeedback.js'

/**
 * LSP 服务器管理器的初始化状态
 */
type InitializationState = 'not-started' | 'pending' | 'success' | 'failed'

/**
 * LSP 服务器管理器的全局单例实例。
 * 在 Claude Code 启动期间初始化。
 */
let lspManagerInstance: LSPServerManager | undefined

/**
 * 当前初始化状态
 */
let initializationState: InitializationState = 'not-started'

/**
 * 上次初始化尝试的错误（如果有）
 */
let initializationError: Error | undefined

/**
 * 生成计数器，用于防止过期的初始化承诺更新状态
 */
let initializationGeneration = 0

/**
 * 当初始化完成时（成功或失败）解析的承诺
 */
let initializationPromise: Promise<void> | undefined

/**
 * 仅测试用的同步重置。shutdownLspServerManager() 是异步的，会关闭实际连接；
 * 此函数仅清除模块作用域的单例状态，以便 reinitializeLspServerManager() 在同一分片的下游测试中
 * 在 'not-started' 状态时提前返回。
 */
export function _resetLspManagerForTesting(): void {
  initializationState = 'not-started'
  initializationError = undefined
  initializationPromise = undefined
  initializationGeneration++
}

/**
 * 获取 LSP 服务器管理器的单例实例。
 * 如果尚未初始化、初始化失败或仍在进行中，则返回 undefined。
 *
 * 调用者应检查 undefined 并优雅处理，因为初始化在 Claude Code 启动期间异步进行。
 * 使用 getInitializationStatus() 来区分挂起、失败和未启动状态。
 */
export function getLspServerManager(): LSPServerManager | undefined {
  // Don't return a broken instance if initialization failed
  if (initializationState === 'failed') {
    return undefined
  }
  return lspManagerInstance
}

/**
 * 获取 LSP 服务器管理器的当前初始化状态。
 *
 * @returns 包含当前状态和错误（如果失败）的状态对象
 */
export function getInitializationStatus():
  | { status: 'not-started' }
  | { status: 'pending' }
  | { status: 'success' }
  | { status: 'failed'; error: Error } {
  if (initializationState === 'failed') {
    return {
      status: 'failed',
      error: initializationError || new Error('Initialization failed'),
    }
  }
  if (initializationState === 'not-started') {
    return { status: 'not-started' }
  }
  if (initializationState === 'pending') {
    return { status: 'pending' }
  }
  return { status: 'success' }
}

/**
 * 检查是否至少有一个语言服务器已连接且健康。
 * 支持 LSPTool.isEnabled()。
 */
export function isLspConnected(): boolean {
  if (initializationState === 'failed') return false
  const manager = getLspServerManager()
  if (!manager) return false
  const servers = manager.getAllServers()
  if (servers.size === 0) return false
  for (const server of servers.values()) {
    if (server.state !== 'error') return true
  }
  return false
}

/**
 * 等待 LSP 服务器管理器初始化完成。
 *
 * 如果初始化已经完成（成功或失败），则立即返回。
 * 如果初始化正在进行中，则等待其完成。
 * 如果初始化尚未开始，则立即返回。
 *
 * @returns 当初始化完成时解析的承诺
 */
export async function waitForInitialization(): Promise<void> {
  // If already initialized or failed, return immediately
  if (initializationState === 'success' || initializationState === 'failed') {
    return
  }

  // If pending and we have a promise, wait for it
  if (initializationState === 'pending' && initializationPromise) {
    await initializationPromise
  }

  // If not started, return immediately (nothing to wait for)
}

/**
 * 初始化 LSP 服务器管理器单例。
 *
 * 此函数在 Claude Code 启动期间调用。它同步创建管理器实例，然后在后台启动异步初始化（加载 LSP 配置），
 * 不会阻塞启动过程。
 *
 * 可以安全地多次调用 - 只会初始化一次（幂等）。
 * 但是，如果之前的初始化失败，再次调用将重试。
 */
export function initializeLspServerManager(): void {
  // --bare / SIMPLE: 无 LSP。LSP 用于编辑器集成（诊断、悬停、REPL 中的跳转到定义）。
  // 脚本化的 -p 调用不需要它。
  if (isBareMode()) {
    return
  }
  logForDebugging('[LSP MANAGER] initializeLspServerManager() called')

  // Skip if already initialized or currently initializing
  if (lspManagerInstance !== undefined && initializationState !== 'failed') {
    logForDebugging(
      '[LSP MANAGER] Already initialized or initializing, skipping',
    )
    return
  }

  // Reset state for retry if previous initialization failed
  if (initializationState === 'failed') {
    lspManagerInstance = undefined
    initializationError = undefined
  }

  // Create the manager instance and mark as pending
  lspManagerInstance = createLSPServerManager()
  initializationState = 'pending'
  logForDebugging('[LSP MANAGER] Created manager instance, state=pending')

  // Increment generation to invalidate any pending initializations
  const currentGeneration = ++initializationGeneration
  logForDebugging(
    `[LSP MANAGER] Starting async initialization (generation ${currentGeneration})`,
  )

  // Start initialization asynchronously without blocking
  // Store the promise so callers can await it via waitForInitialization()
  initializationPromise = lspManagerInstance
    .initialize()
    .then(() => {
      // Only update state if this is still the current initialization
      if (currentGeneration === initializationGeneration) {
        initializationState = 'success'
        logForDebugging('LSP server manager initialized successfully')

        // Register passive notification handlers for diagnostics
        if (lspManagerInstance) {
          registerLSPNotificationHandlers(lspManagerInstance)
        }
      }
    })
    .catch((error: unknown) => {
      // Only update state if this is still the current initialization
      if (currentGeneration === initializationGeneration) {
        initializationState = 'failed'
        initializationError = error as Error
        // Clear the instance since it's not usable
        lspManagerInstance = undefined

        logError(error as Error)
        logForDebugging(
          `Failed to initialize LSP server manager: ${errorMessage(error)}`,
        )
      }
    })
}

/**
 * 强制重新初始化 LSP 服务器管理器，即使之前已成功初始化。
 * 在插件缓存清除后从 refreshActivePlugins() 调用，以便获取新加载的插件 LSP 服务器。
 *
 * 修复 https://github.com/anthropics/claude-code/issues/15521：
 * loadAllPlugins() 被记忆化，可能在启动早期（通过 setup.ts 中的 getCommands 预取）
 * 在市场协调之前调用，缓存空插件列表。然后 initializeLspServerManager() 读取
 * 该过期的记忆化结果并使用 0 个服务器进行初始化。与命令/代理/钩子/MCP 不同，
 * LSP 从未在插件刷新时重新初始化。
 *
 * 当没有 LSP 插件更改时调用是安全的：initialize() 只是配置解析（服务器在首次使用时延迟启动）。
 * 在挂起初始化期间也安全：生成计数器会使进行中的承诺无效。
 */
export function reinitializeLspServerManager(): void {
  if (initializationState === 'not-started') {
    // initializeLspServerManager() 从未被调用（例如无头子命令路径）。
    // 现在不要启动它。
    return
  }

  logForDebugging('[LSP MANAGER] reinitializeLspServerManager() called')

  // 尽力关闭旧实例上运行的任何服务器，以便 /reload-plugins 不会泄漏子进程。
  // 即发即弃：主要用例（问题 #15521）有 0 个服务器，所以这通常是无操作。
  if (lspManagerInstance) {
    void lspManagerInstance.shutdown().catch(err => {
      logForDebugging(
        `[LSP MANAGER] old instance shutdown during reinit failed: ${errorMessage(err)}`,
      )
    })
  }

  // 强制 initializeLspServerManager() 中的幂等性检查通过。
  // 生成计数器处理使任何进行中的初始化无效。
  lspManagerInstance = undefined
  initializationState = 'not-started'
  initializationError = undefined

  initializeLspServerManager()
}

/**
 * 关闭 LSP 服务器管理器并清理资源。
 *
 * 此函数应在 Claude Code 关闭期间调用。停止所有运行的 LSP 服务器并清除内部状态。
 * 在未初始化时调用是安全的（无操作）。
 *
 * 注意：关闭期间的错误会被记录用于监控，但不会传播给调用者。
 * 即使关闭失败，状态也会始终清除，以防止资源累积。
 * 这在应用程序退出且无法恢复时是可接受的。
 *
 * @returns 当关闭完成时解析的承诺（错误被吞掉）
 */
export async function shutdownLspServerManager(): Promise<void> {
  if (lspManagerInstance === undefined) {
    return
  }

  try {
    await lspManagerInstance.shutdown()
    logForDebugging('LSP server manager shut down successfully')
  } catch (error: unknown) {
    logError(error as Error)
    logForDebugging(
      `Failed to shutdown LSP server manager: ${errorMessage(error)}`,
    )
  } finally {
    // Always clear state even if shutdown failed
    lspManagerInstance = undefined
    initializationState = 'not-started'
    initializationError = undefined
    initializationPromise = undefined
    // Increment generation to invalidate any pending initializations
    initializationGeneration++
  }
}

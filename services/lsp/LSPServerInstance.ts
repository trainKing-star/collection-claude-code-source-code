import * as path from 'path'
import { pathToFileURL } from 'url'
import type { InitializeParams } from 'vscode-languageserver-protocol'
import { getCwd } from '../../utils/cwd.js'
import { logForDebugging } from '../../utils/debug.js'
import { errorMessage } from '../../utils/errors.js'
import { logError } from '../../utils/log.js'
import { sleep } from '../../utils/sleep.js'
import type { createLSPClient as createLSPClientType } from './LSPClient.js'
import type { LspServerState, ScopedLspServerConfig } from './types.js'

/**
 * "内容修改"的 LSP 错误代码 - 表示在请求处理期间服务器状态发生了变化
 * （例如，rust-analyzer 仍在索引项目）。
 * 这是一个可以重试的临时错误。
 */
const LSP_ERROR_CONTENT_MODIFIED = -32801

/**
 * 临时 LSP 错误（如"内容修改"）的最大重试次数。
 */
const MAX_RETRIES_FOR_TRANSIENT_ERRORS = 3

/**
 * 临时错误指数退避的基础延迟（毫秒）。
 * 实际延迟：500ms、1000ms、2000ms
 */
const RETRY_BASE_DELAY_MS = 500
/**
 * createLSPServerInstance 返回的 LSP 服务器实例接口。
 * 通过状态跟踪和健康监控管理单个 LSP 服务器的生命周期。
 */
export type LSPServerInstance = {
  /** 唯一服务器标识符 */
  readonly name: string
  /** 服务器配置 */
  readonly config: ScopedLspServerConfig
  /** 当前服务器状态 */
  readonly state: LspServerState
  /** 服务器最后启动的时间 */
  readonly startTime: Date | undefined
  /** 最后遇到的错误 */
  readonly lastError: Error | undefined
  /** restart() 被调用的次数 */
  readonly restartCount: number
  /** 启动服务器并初始化 */
  start(): Promise<void>
  /** 优雅地停止服务器 */
  stop(): Promise<void>
  /** 手动重启服务器（先停止后启动） */
  restart(): Promise<void>
  /** 检查服务器是否健康并准备好处理请求 */
  isHealthy(): boolean
  /** 向服务器发送 LSP 请求 */
  sendRequest<T>(method: string, params: unknown): Promise<T>
  /** 向服务器发送 LSP 通知（即发即弃） */
  sendNotification(method: string, params: unknown): Promise<void>
  /** 注册 LSP 通知的处理程序 */
  onNotification(method: string, handler: (params: unknown) => void): void
  /** 注册来自服务器的 LSP 请求的处理程序 */
  onRequest<TParams, TResult>(
    method: string,
    handler: (params: TParams) => TResult | Promise<TResult>,
  ): void
}

/**
 * 创建并管理单个 LSP 服务器实例。
 *
 * 使用工厂函数模式和闭包进行状态封装（避免使用类）。
 * 为 LSP 服务器提供状态跟踪、健康监控和请求转发。
 * 支持带有可配置重试限制的手动重启。
 *
 * 状态机转换：
 * - stopped → starting → running
 * - running → stopping → stopped
 * - any → error (失败时)
 * - error → starting (重试时)
 *
 * @param name - 此服务器实例的唯一标识符
 * @param config - 服务器配置，包括命令、参数和限制
 * @returns 具有生命周期管理方法的 LSP 服务器实例
 *
 * @example
 * const instance = createLSPServerInstance('my-server', config)
 * await instance.start()
 * const result = await instance.sendRequest('textDocument/definition', params)
 * await instance.stop()
 */
export function createLSPServerInstance(
  name: string,
  config: ScopedLspServerConfig,
): LSPServerInstance {
  // Validate that unimplemented fields are not set
  if (config.restartOnCrash !== undefined) {
    throw new Error(
      `LSP server '${name}': restartOnCrash is not yet implemented. Remove this field from the configuration.`,
    )
  }
  if (config.shutdownTimeout !== undefined) {
    throw new Error(
      `LSP server '${name}': shutdownTimeout is not yet implemented. Remove this field from the configuration.`,
    )
  }

  // 通过闭包封装的私有状态。延迟加载 LSPClient，以便
  // vscode-jsonrpc (~129KB) 仅在实际实例化 LSP 服务器时加载，
  // 而不是在静态导入链到达此模块时加载。
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createLSPClient } = require('./LSPClient.js') as {
    createLSPClient: typeof createLSPClientType
  }
  let state: LspServerState = 'stopped'
  let startTime: Date | undefined
  let lastError: Error | undefined
  let restartCount = 0
  let crashRecoveryCount = 0
  // 传播崩溃状态，以便 ensureServerStarted 可以在下次使用时重启。
  // 没有这个，崩溃后状态会保持为 'running'，服务器永远不会
  // 重启（僵尸状态）。
  const client = createLSPClient(name, error => {
    state = 'error'
    lastError = error
    crashRecoveryCount++
  })

  /**
   * 启动 LSP 服务器并使用工作区信息初始化它。
   *
   * 如果服务器已经在运行或正在启动，此方法会立即返回。
   * 失败时，将状态设置为 'error'，记录监控信息并抛出异常。
   *
   * @throws {Error} 如果服务器启动或初始化失败
   */
  async function start(): Promise<void> {
    if (state === 'running' || state === 'starting') {
      return
    }

    // 限制崩溃恢复尝试次数，以防止持续崩溃的服务器在每次传入请求时
    // 产生无限的子进程。
    const maxRestarts = config.maxRestarts ?? 3
    if (state === 'error' && crashRecoveryCount > maxRestarts) {
      const error = new Error(
        `LSP server '${name}' exceeded max crash recovery attempts (${maxRestarts})`,
      )
      lastError = error
      logError(error)
      throw error
    }

    let initPromise: Promise<unknown> | undefined
    try {
      state = 'starting'
      logForDebugging(`Starting LSP server instance: ${name}`)

      // Start the client
      await client.start(config.command, config.args || [], {
        env: config.env,
        cwd: config.workspaceFolder,
      })

      // Initialize with workspace info
      const workspaceFolder = config.workspaceFolder || getCwd()
      const workspaceUri = pathToFileURL(workspaceFolder).href

      const initParams: InitializeParams = {
        processId: process.pid,

        // 从插件配置传递服务器特定的初始化选项
        // vue-language-server 需要，其他服务器可选
        // 提供空对象作为默认值，以避免服务器中出现未定义错误
        // 那些服务器期望这个字段存在
        initializationOptions: config.initializationOptions ?? {},

        // 现代方法（LSP 3.16+）- Pyright、gopls 需要
        workspaceFolders: [
          {
            uri: workspaceUri,
            name: path.basename(workspaceFolder),
          },
        ],

        // 已弃用的字段 - 一些服务器仍然需要这些字段来正确解析 URI
        rootPath: workspaceFolder, // 在 LSP 3.8 中已弃用，但一些服务器需要
        rootUri: workspaceUri, // 在 LSP 3.16 中已弃用，但 typescript-language-server 需要用于 goToDefinition

        // 客户端能力 - 声明我们支持的功能
        capabilities: {
          workspace: {
            // 不声称支持 workspace/configuration，因为我们没有实现它
            // 这可以防止服务器请求我们无法提供的配置
            configuration: false,
            // 不声称支持工作区文件夹更改，因为我们不处理
            // workspace/didChangeWorkspaceFolders 通知
            workspaceFolders: false,
          },
          textDocument: {
            synchronization: {
              dynamicRegistration: false,
              willSave: false,
              willSaveWaitUntil: false,
              didSave: true,
            },
            publishDiagnostics: {
              relatedInformation: true,
              tagSupport: {
                valueSet: [1, 2], // Unnecessary (1), Deprecated (2)
              },
              versionSupport: false,
              codeDescriptionSupport: true,
              dataSupport: false,
            },
            hover: {
              dynamicRegistration: false,
              contentFormat: ['markdown', 'plaintext'],
            },
            definition: {
              dynamicRegistration: false,
              linkSupport: true,
            },
            references: {
              dynamicRegistration: false,
            },
            documentSymbol: {
              dynamicRegistration: false,
              hierarchicalDocumentSymbolSupport: true,
            },
            callHierarchy: {
              dynamicRegistration: false,
            },
          },
          general: {
            positionEncodings: ['utf-16'],
          },
        },
      }

      initPromise = client.initialize(initParams)
      if (config.startupTimeout !== undefined) {
        await withTimeout(
          initPromise,
          config.startupTimeout,
          `LSP server '${name}' timed out after ${config.startupTimeout}ms during initialization`,
        )
      } else {
        await initPromise
      }

      state = 'running'
      startTime = new Date()
      crashRecoveryCount = 0
      logForDebugging(`LSP server instance started: ${name}`)
    } catch (error) {
      // Clean up the spawned child process on timeout/error
      client.stop().catch(() => {})
      // Prevent unhandled rejection from abandoned initialize promise
      initPromise?.catch(() => {})
      state = 'error'
      lastError = error as Error
      logError(error)
      throw error
    }
  }

  /**
   * 优雅地停止 LSP 服务器。
   *
   * 如果已经停止或正在停止，立即返回。
   * 失败时，将状态设置为 'error'，记录监控信息并抛出异常。
   *
   * @throws {Error} 如果服务器停止失败
   */
  async function stop(): Promise<void> {
    if (state === 'stopped' || state === 'stopping') {
      return
    }

    try {
      state = 'stopping'
      await client.stop()
      state = 'stopped'
      logForDebugging(`LSP server instance stopped: ${name}`)
    } catch (error) {
      state = 'error'
      lastError = error as Error
      logError(error)
      throw error
    }
  }

  /**
   * 通过停止和启动服务器来手动重启它。
   *
   * 增加 restartCount 并强制执行 maxRestarts 限制。
   * 注意：这不是自动的 - 必须显式调用。
   *
   * @throws {Error} 如果停止或启动失败，或者 restartCount 超过 config.maxRestarts（默认：3）
   */
  async function restart(): Promise<void> {
    try {
      await stop()
    } catch (error) {
      const stopError = new Error(
        `Failed to stop LSP server '${name}' during restart: ${errorMessage(error)}`,
      )
      logError(stopError)
      throw stopError
    }

    restartCount++

    const maxRestarts = config.maxRestarts ?? 3
    if (restartCount > maxRestarts) {
      const error = new Error(
        `Max restart attempts (${maxRestarts}) exceeded for server '${name}'`,
      )
      logError(error)
      throw error
    }

    try {
      await start()
    } catch (error) {
      const startError = new Error(
        `Failed to start LSP server '${name}' during restart (attempt ${restartCount}/${maxRestarts}): ${errorMessage(error)}`,
      )
      logError(startError)
      throw startError
    }
  }

  /**
   * 检查服务器是否健康并准备好处理请求。
   *
   * @returns 如果状态为 'running' 且客户端已完成初始化，则返回 true
   */
  function isHealthy(): boolean {
    return state === 'running' && client.isInitialized
  }

  /**
   * 向服务器发送带有临时错误重试逻辑的 LSP 请求。
   *
   * 在发送前检查服务器健康状况，并使用上下文包装错误。
   * 自动重试"内容修改"错误（代码 -32801），这些错误发生在
   * 像 rust-analyzer 这样的服务器仍在索引时。这是预期的 LSP 行为，
   * 根据 LSP 规范，客户端应该静默重试。
   *
   * @param method - LSP 方法名称（例如，'textDocument/definition'）
   * @param params - 方法特定的参数
   * @returns 服务器的响应
   * @throws {Error} 如果服务器不健康或所有重试后请求失败
   */
  async function sendRequest<T>(method: string, params: unknown): Promise<T> {
    if (!isHealthy()) {
      const error = new Error(
        `Cannot send request to LSP server '${name}': server is ${state}` +
          `${lastError ? `, last error: ${lastError.message}` : ''}`,
      )
      logError(error)
      throw error
    }

    let lastAttemptError: Error | undefined

    for (
      let attempt = 0;
      attempt <= MAX_RETRIES_FOR_TRANSIENT_ERRORS;
      attempt++
    ) {
      try {
        return await client.sendRequest(method, params)
      } catch (error) {
        lastAttemptError = error as Error

        // 检查这是否是一个我们应该重试的临时"内容修改"错误
        // 这在 rust-analyzer 初始项目索引期间经常发生。
        // 我们使用鸭子类型而不是 instanceof，因为依赖树中可能有多个
        // 版本的 vscode-jsonrpc（8.2.0 vs 8.2.1）。
        const errorCode = (error as { code?: number }).code
        const isContentModifiedError =
          typeof errorCode === 'number' &&
          errorCode === LSP_ERROR_CONTENT_MODIFIED

        if (
          isContentModifiedError &&
          attempt < MAX_RETRIES_FOR_TRANSIENT_ERRORS
        ) {
          const delay = RETRY_BASE_DELAY_MS * Math.pow(2, attempt)
          logForDebugging(
            `LSP request '${method}' to '${name}' got ContentModified error, ` +
              `retrying in ${delay}ms (attempt ${attempt + 1}/${MAX_RETRIES_FOR_TRANSIENT_ERRORS})…`,
          )
          await sleep(delay)
          continue
        }

        // Non-retryable error or max retries exceeded
        break
      }
    }

    // All retries failed or non-retryable error
    const requestError = new Error(
      `LSP request '${method}' failed for server '${name}': ${lastAttemptError?.message ?? 'unknown error'}`,
    )
    logError(requestError)
    throw requestError
  }

  /**
   * 向 LSP 服务器发送通知（即发即弃）。
   * 用于文件同步（didOpen、didChange、didClose）。
   */
  async function sendNotification(
    method: string,
    params: unknown,
  ): Promise<void> {
    if (!isHealthy()) {
      const error = new Error(
        `Cannot send notification to LSP server '${name}': server is ${state}`,
      )
      logError(error)
      throw error
    }

    try {
      await client.sendNotification(method, params)
    } catch (error) {
      const notificationError = new Error(
        `LSP notification '${method}' failed for server '${name}': ${errorMessage(error)}`,
      )
      logError(notificationError)
      throw notificationError
    }
  }

  /**
   * 注册来自服务器的 LSP 通知的处理程序。
   *
   * @param method - LSP 通知方法（例如，'window/logMessage'）
   * @param handler - 处理通知的回调函数
   */
  function onNotification(
    method: string,
    handler: (params: unknown) => void,
  ): void {
    client.onNotification(method, handler)
  }

  /**
   * 注册来自服务器的 LSP 请求的处理程序。
   *
   * 一些 LSP 服务器会向客户端发送请求（反向方向）。
   * 这允许为此类请求注册处理程序。
   *
   * @param method - LSP 请求方法（例如，'workspace/configuration'）
   * @param handler - 处理请求并返回响应的回调函数
   */
  function onRequest<TParams, TResult>(
    method: string,
    handler: (params: TParams) => TResult | Promise<TResult>,
  ): void {
    client.onRequest(method, handler)
  }

  // Return public API
  return {
    name,
    config,
    get state() {
      return state
    },
    get startTime() {
      return startTime
    },
    get lastError() {
      return lastError
    },
    get restartCount() {
      return restartCount
    },
    start,
    stop,
    restart,
    isHealthy,
    sendRequest,
    sendNotification,
    onNotification,
    onRequest,
  }
}

/**
 * 让一个承诺与超时竞争。无论结果如何都清理计时器，
 * 以避免来自孤立的 setTimeout 回调的未处理拒绝。
 */
function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  message: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout((rej, msg) => rej(new Error(msg)), ms, reject, message)
  })
  return Promise.race([promise, timeoutPromise]).finally(() =>
    clearTimeout(timer!),
  )
}

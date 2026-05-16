/** 默认每会话超时时间（24小时）。 */
export const DEFAULT_SESSION_TIMEOUT_MS = 24 * 60 * 60 * 1000

/** 附加到桥接认证错误的可重用登录指南。 */
export const BRIDGE_LOGIN_INSTRUCTION =
  '远程控制仅适用于 claude.ai 订阅。请使用 `/login` 以您的 claude.ai 账户登录。'

/** 当未授权运行 `claude remote-control` 时打印的完整错误。 */
export const BRIDGE_LOGIN_ERROR =
  '错误：您必须登录才能使用远程控制。\n\n' +
  BRIDGE_LOGIN_INSTRUCTION

/** 当用户断开远程控制连接时显示（通过 /remote-control 或 ultraplan 启动）。 */
export const REMOTE_CONTROL_DISCONNECTED_MSG = '远程控制已断开连接。'

// --- Protocol types for the environments API ---

export type WorkData = {
  type: 'session' | 'healthcheck'
  id: string
}

export type WorkResponse = {
  id: string
  type: 'work'
  environment_id: string
  state: string
  data: WorkData
  secret: string // base64url-encoded JSON
  created_at: string
}

export type WorkSecret = {
  version: number
  session_ingress_token: string
  api_base_url: string
  sources: Array<{
    type: string
    git_info?: { type: string; repo: string; ref?: string; token?: string }
  }>
  auth: Array<{ type: string; token: string }>
  claude_code_args?: Record<string, string> | null
  mcp_config?: unknown | null
  environment_variables?: Record<string, string> | null
  /**
   * 服务器驱动的 CCR v2 选择器。当会话通过 v2 兼容层（ccr_v2_compat_enabled）创建时，
   * 由 prepare_work_secret() 设置。与 BYOC 运行器在 environment-runner/sessionExecutor.ts 中读取的字段相同。
   */
  use_code_sessions?: boolean
}

export type SessionDoneStatus = 'completed' | 'failed' | 'interrupted'

export type SessionActivityType = 'tool_start' | 'text' | 'result' | 'error'

export type SessionActivity = {
  type: SessionActivityType
  summary: string // e.g. "Editing src/foo.ts", "Reading package.json"
  timestamp: number
}

/**
 * `claude remote-control` 如何选择会话工作目录。
 * - `single-session`：在当前目录中一个会话，会话结束时桥接拆除
 * - `worktree`：持久服务器，每个会话获得一个隔离的 git worktree
 * - `same-dir`：持久服务器，每个会话共享当前目录（可能互相覆盖）
 */
export type SpawnMode = 'single-session' | 'worktree' | 'same-dir'

/**
 * 此代码库产生的已知 worker_type 值。在环境注册时作为 `metadata.worker_type` 发送，
 * 以便 claude.ai 可以按来源过滤会话选择器（例如，助手选项卡只显示助手工作器）。
 * 后端将此视为不透明字符串 — 桌面协作发送 `"cowork"`，不在此联合类型中。
 * REPL 代码使用此窄类型以确保其自身的穷举性；线级字段接受任何字符串。
 */
export type BridgeWorkerType = 'claude_code' | 'claude_code_assistant'

export type BridgeConfig = {
  dir: string
  machineName: string
  branch: string
  gitRepoUrl: string | null
  maxSessions: number
  spawnMode: SpawnMode
  verbose: boolean
  sandbox: boolean
  /** 标识此桥接实例的客户端生成 UUID。 */
  bridgeId: string
  /**
   * 作为 metadata.worker_type 发送，以便 Web 客户端可以按来源过滤。
   * 后端将此视为不透明 — 任何字符串，不仅限于 BridgeWorkerType。
   */
  workerType: string
  /** 用于幂等环境注册的客户端生成 UUID。 */
  environmentId: string
  /**
   * 重新注册时重用的后端颁发的 environment_id。设置后，
   * 后端将注册视为重新连接到现有环境，而不是创建新环境。
   * 由 `claude remote-control --session-id` 恢复使用。必须是后端格式的 ID —
   * 客户端 UUID 会被 400 拒绝。
   */
  reuseEnvironmentId?: string
  /** 桥接连接的 API 基础 URL（用于轮询）。 */
  apiBaseUrl: string
  /** WebSocket 连接的会话入口基础 URL（本地可能与 apiBaseUrl 不同）。 */
  sessionIngressUrl: string
  /** 通过 --debug-file 传递的调试文件路径。 */
  debugFile?: string
  /** 每会话超时时间（毫秒）。超过此时间的会话将被终止。 */
  sessionTimeoutMs?: number
}

// --- Dependency interfaces (for testability) ---

/**
 * 发送回会话的 control_response 事件（例如权限决策）。
 * 根据 SDK 协议，`subtype` 为 `'success'`；内部 `response`
 * 携带权限决策负载（例如 `{ behavior: 'allow' }`）。
 */
export type PermissionResponseEvent = {
  type: 'control_response'
  response: {
    subtype: 'success'
    request_id: string
    response: Record<string, unknown>
  }
}

export type BridgeApiClient = {
  registerBridgeEnvironment(config: BridgeConfig): Promise<{
    environment_id: string
    environment_secret: string
  }>
  pollForWork(
    environmentId: string,
    environmentSecret: string,
    signal?: AbortSignal,
    reclaimOlderThanMs?: number,
  ): Promise<WorkResponse | null>
  acknowledgeWork(
    environmentId: string,
    workId: string,
    sessionToken: string,
  ): Promise<void>
  /** 通过环境 API 停止工作项。 */
  stopWork(environmentId: string, workId: string, force: boolean): Promise<void>
  /** 在优雅关闭时注销/删除桥接环境。 */
  deregisterEnvironment(environmentId: string): Promise<void>
  /** 通过会话事件 API 向会话发送权限响应（control_response）。 */
  sendPermissionResponseEvent(
    sessionId: string,
    event: PermissionResponseEvent,
    sessionToken: string,
  ): Promise<void>
  /** 归档会话，使其不再在服务器上显示为活动状态。 */
  archiveSession(sessionId: string): Promise<void>
  /**
   * 强制停止过时的工作器实例并在环境上重新排队会话。
   * 由 `--session-id` 用于在原始桥接死亡后恢复会话。
   */
  reconnectSession(environmentId: string, sessionId: string): Promise<void>
  /**
   * 为活动工作项发送轻量级心跳，延长其租约。
   * 使用 SessionIngressAuth（JWT，无数据库命中）而不是 EnvironmentSecretAuth。
   * 返回服务器的租约状态响应。
   */
  heartbeatWork(
    environmentId: string,
    workId: string,
    sessionToken: string,
  ): Promise<{ lease_extended: boolean; state: string }>
}

export type SessionHandle = {
  sessionId: string
  done: Promise<SessionDoneStatus>
  kill(): void
  forceKill(): void
  activities: SessionActivity[] // ring buffer of recent activities (last ~10)
  currentActivity: SessionActivity | null // most recent
  accessToken: string // 用于 API 调用的 session_ingress_token
  lastStderr: string[] // 最后几行 stderr 的环形缓冲区
  writeStdin(data: string): void // 直接写入子进程 stdin
  /** 更新运行中会话的访问令牌（例如令牌刷新后）。 */
  updateAccessToken(token: string): void
}

export type SessionSpawnOpts = {
  sessionId: string
  sdkUrl: string
  accessToken: string
  /** 当为 true 时，使用 CCR v2 环境变量生成子进程（SSE 传输 + CCRClient）。 */
  useCcrV2?: boolean
  /** 当 useCcrV2 为 true 时必需。从 POST /worker/register 获取。 */
  workerEpoch?: number
  /**
   * 在子进程 stdout 上看到的第一条真实用户消息的文本（通过 --replay-user-messages）触发一次。
   * 允许调用者在会话标题不存在时派生一个。跳过工具结果和合成用户消息。
   */
  onFirstUserMessage?: (text: string) => void
}

export type SessionSpawner = {
  spawn(opts: SessionSpawnOpts, dir: string): SessionHandle
}

export type BridgeLogger = {
  printBanner(config: BridgeConfig, environmentId: string): void
  logSessionStart(sessionId: string, prompt: string): void
  logSessionComplete(sessionId: string, durationMs: number): void
  logSessionFailed(sessionId: string, error: string): void
  logStatus(message: string): void
  logVerbose(message: string): void
  logError(message: string): void
  /** 从连接错误恢复后记录重连成功事件。 */
  logReconnected(disconnectedMs: number): void
  /** 显示带有仓库/分支信息和微光动画的空闲状态。 */
  updateIdleStatus(): void
  /** 在实时显示中显示重连状态。 */
  updateReconnectingStatus(delayStr: string, elapsedStr: string): void
  updateSessionStatus(
    sessionId: string,
    elapsed: string,
    activity: SessionActivity,
    trail: string[],
  ): void
  clearStatus(): void
  /** 设置状态行显示的仓库信息。 */
  setRepoInfo(repoName: string, branch: string): void
  /** 设置显示在状态行上方的调试日志通配符（ant 用户）。 */
  setDebugLogPath(path: string): void
  /** 当会话开始时转换到 "Attached" 状态。 */
  setAttached(sessionId: string): void
  /** 在实时显示中显示失败状态。 */
  updateFailedStatus(error: string): void
  /** 切换二维码可见性。 */
  toggleQr(): void
  /** 更新 "<n> of <m> 会话" 指示器和生成模式提示。 */
  updateSessionCount(active: number, max: number, mode: SpawnMode): void
  /** 更新会话计数行中显示的生成模式。传递 null 以隐藏（单会话或切换不可用）。 */
  setSpawnModeDisplay(mode: 'same-dir' | 'worktree' | null): void
  /** 为多会话显示注册新会话（在生成成功后调用）。 */
  addSession(sessionId: string, url: string): void
  /** 更新多会话列表中每个会话的活动摘要（正在运行的工具）。 */
  updateSessionActivity(sessionId: string, activity: SessionActivity): void
  /**
   * 设置会话的显示标题。在多会话模式下，更新项目符号列表条目。
   * 在单会话模式下，还在主状态行中显示标题。
   * 触发渲染（防止重连/失败状态）。
   */
  setSessionTitle(sessionId: string, title: string): void
  /** 当会话结束时从多会话显示中移除会话。 */
  removeSession(sessionId: string): void
  /** 强制重新渲染状态显示（用于多会话活动刷新）。 */
  refreshDisplay(): void
}

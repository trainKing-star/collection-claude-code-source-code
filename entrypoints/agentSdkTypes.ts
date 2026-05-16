/**
 * Claude Code Agent SDK类型的主入口点。
 *
 * 此文件从以下位置重新导出公共SDK API：
 * - sdk/coreTypes.ts - 常见的可序列化类型（消息、配置）
 * - sdk/runtimeTypes.ts - 非可序列化类型（回调、接口）
 *
 * 需要控制协议类型的SDK构建者应直接从
 * sdk/controlTypes.ts导入。
 */

import type {
  CallToolResult,
  ToolAnnotations,
} from '@modelcontextprotocol/sdk/types.js'

// 用于SDK构建者的控制协议类型（bridge子路径消费者）
/** @alpha */
export type {
  SDKControlRequest,
  SDKControlResponse,
} from './sdk/controlTypes.js'
// 重新导出核心类型（常见的可序列化类型）
export * from './sdk/coreTypes.js'
// 重新导出运行时类型（回调、带方法的接口）
export * from './sdk/runtimeTypes.js'

// 重新导出设置类型（从设置JSON模式生成）
export type { Settings } from './sdk/settingsTypes.generated.js'
// 重新导出工具类型（在SDK API稳定之前都标记为@internal）
export * from './sdk/toolTypes.js'

// ============================================================================
// Functions
// ============================================================================

import type {
  SDKMessage,
  SDKResultMessage,
  SDKSessionInfo,
  SDKUserMessage,
} from './sdk/coreTypes.js'
// Import types needed for function signatures
import type {
  AnyZodRawShape,
  ForkSessionOptions,
  ForkSessionResult,
  GetSessionInfoOptions,
  GetSessionMessagesOptions,
  InferShape,
  InternalOptions,
  InternalQuery,
  ListSessionsOptions,
  McpSdkServerConfigWithInstance,
  Options,
  Query,
  SDKSession,
  SDKSessionOptions,
  SdkMcpToolDefinition,
  SessionMessage,
  SessionMutationOptions,
} from './sdk/runtimeTypes.js'

export type {
  ListSessionsOptions,
  GetSessionInfoOptions,
  SessionMutationOptions,
  ForkSessionOptions,
  ForkSessionResult,
  SDKSessionInfo,
}

export function tool<Schema extends AnyZodRawShape>(
  _name: string,
  _description: string,
  _inputSchema: Schema,
  _handler: (
    args: InferShape<Schema>,
    extra: unknown,
  ) => Promise<CallToolResult>,
  _extras?: {
    annotations?: ToolAnnotations
    searchHint?: string
    alwaysLoad?: boolean
  },
): SdkMcpToolDefinition<Schema> {
  throw new Error('not implemented')
}

type CreateSdkMcpServerOptions = {
  name: string
  version?: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tools?: Array<SdkMcpToolDefinition<any>>
}

/**
 * 创建一个可以与SDK传输一起使用的MCP服务器实例。
 * 这允许SDK用户定义在同一进程中运行的自定义工具。
 *
 * 如果您的SDK MCP调用将运行超过60秒，请覆盖CLAUDE_CODE_STREAM_CLOSE_TIMEOUT
 */
export function createSdkMcpServer(
  _options: CreateSdkMcpServerOptions,
): McpSdkServerConfigWithInstance {
  throw new Error('not implemented')
}

export class AbortError extends Error {}

/** @internal */
export function query(_params: {
  prompt: string | AsyncIterable<SDKUserMessage>
  options?: InternalOptions
}): InternalQuery
export function query(_params: {
  prompt: string | AsyncIterable<SDKUserMessage>
  options?: Options
}): Query
export function query(): Query {
  throw new Error('query is not implemented in the SDK')
}

/**
 * V2 API - 不稳定
 * 为多轮对话创建一个持久会话。
 * @alpha
 */
export function unstable_v2_createSession(
  _options: SDKSessionOptions,
): SDKSession {
  throw new Error('unstable_v2_createSession is not implemented in the SDK')
}

/**
 * V2 API - 不稳定
 * 通过ID恢复现有的会话。
 * @alpha
 */
export function unstable_v2_resumeSession(
  _sessionId: string,
  _options: SDKSessionOptions,
): SDKSession {
  throw new Error('unstable_v2_resumeSession is not implemented in the SDK')
}

// @[MODEL LAUNCH]: Update the example model ID in this docstring.
/**
 * V2 API - 不稳定
 * 单次提示的便捷函数。
 * @alpha
 *
 * @example
 * ```typescript
 * const result = await unstable_v2_prompt("What files are here?", {
 *   model: 'claude-sonnet-4-6'
 * })
 * ```
 */
export async function unstable_v2_prompt(
  _message: string,
  _options: SDKSessionOptions,
): Promise<SDKResultMessage> {
  throw new Error('unstable_v2_prompt is not implemented in the SDK')
}

/**
 * 从会话的JSONL转录文件中读取会话的对话消息。
 *
 * 解析转录，通过parentUuid链接构建对话链，
 * 并按时间顺序返回用户/助手消息。在选项中设置
 * `includeSystemMessages: true`以同时包含系统消息。
 *
 * @param sessionId - 要读取的会话的UUID
 * @param options - 可选的dir、limit、offset和includeSystemMessages
 * @returns 消息数组，如果会话未找到则返回空数组
 */
export async function getSessionMessages(
  _sessionId: string,
  _options?: GetSessionMessagesOptions,
): Promise<SessionMessage[]> {
  throw new Error('getSessionMessages is not implemented in the SDK')
}

/**
 * 列出带有元数据的会话。
 *
 * 当提供`dir`时，返回该项目目录及其git工作树的会话。当省略时，返回所有
 * 项目的会话。
 *
 * 使用`limit`和`offset`进行分页。
 *
 * @example
 * ```typescript
 * // 列出特定项目的会话
 * const sessions = await listSessions({ dir: '/path/to/project' })
 *
 * // 分页
 * const page1 = await listSessions({ limit: 50 })
 * const page2 = await listSessions({ limit: 50, offset: 50 })
 * ```
 */
export async function listSessions(
  _options?: ListSessionsOptions,
): Promise<SDKSessionInfo[]> {
  throw new Error('listSessions is not implemented in the SDK')
}

/**
 * 通过ID读取单个会话的元数据。与`listSessions`不同，这只
 * 读取单个会话文件，而不是项目中的每个会话。
 * 如果会话文件未找到、是侧链会话或没有可提取的摘要，则返回undefined。
 *
 * @param sessionId - 会话的UUID
 * @param options - `{ dir?: string }`项目路径；省略以搜索所有项目目录
 */
export async function getSessionInfo(
  _sessionId: string,
  _options?: GetSessionInfoOptions,
): Promise<SDKSessionInfo | undefined> {
  throw new Error('getSessionInfo is not implemented in the SDK')
}

/**
 * 重命名会话。向会话的JSONL文件追加一个自定义标题条目。
 * @param sessionId - 会话的UUID
 * @param title - 新标题
 * @param options - `{ dir?: string }`项目路径；省略以搜索所有项目
 */
export async function renameSession(
  _sessionId: string,
  _title: string,
  _options?: SessionMutationOptions,
): Promise<void> {
  throw new Error('renameSession is not implemented in the SDK')
}

/**
 * 为会话添加标签。传递null以清除标签。
 * @param sessionId - 会话的UUID
 * @param tag - 标签字符串，或null以清除
 * @param options - `{ dir?: string }`项目路径；省略以搜索所有项目
 */
export async function tagSession(
  _sessionId: string,
  _tag: string | null,
  _options?: SessionMutationOptions,
): Promise<void> {
  throw new Error('tagSession is not implemented in the SDK')
}

/**
 * 将会话分叉到一个带有新UUID的新分支中。
 *
 * 将转录消息从源会话复制到新会话文件中，
 * 重新映射每个消息UUID并保留parentUuid链。支持
 * `upToMessageId`以从对话中的特定点分支。
 *
 * 分叉的会话开始时没有撤销历史（文件历史快照不会被复制）。
 *
 * @param sessionId - 源会话的UUID
 * @param options - `{ dir?, upToMessageId?, title? }`
 * @returns `{ sessionId }` — 新分叉会话的UUID
 */
export async function forkSession(
  _sessionId: string,
  _options?: ForkSessionOptions,
): Promise<ForkSessionResult> {
  throw new Error('forkSession is not implemented in the SDK')
}

// ============================================================================
// Assistant daemon primitives (internal)
// ============================================================================

/**
 * 来自`<dir>/.claude/scheduled_tasks.json`的计划任务。
 * @internal
 */
export type CronTask = {
  id: string
  cron: string
  prompt: string
  createdAt: number
  recurring?: boolean
}

/**
 * Cron调度器调优旋钮（抖动+过期）。在CLI会话中从
 * `tengu_kairos_cron_config` GrowthBook配置运行时获取；守护进程主机
 * 通过`watchScheduledTasks({ getJitterConfig })`传递此配置以获得
 * 相同的调优。
 * @internal
 */
export type CronJitterConfig = {
  recurringFrac: number
  recurringCapMs: number
  oneShotMaxMs: number
  oneShotFloorMs: number
  oneShotMinuteMod: number
  recurringMaxAgeMs: number
}

/**
 * 由`watchScheduledTasks()`产生的事件。
 * @internal
 */
export type ScheduledTaskEvent =
  | { type: 'fire'; task: CronTask }
  | { type: 'missed'; tasks: CronTask[] }

/**
 * 由`watchScheduledTasks()`返回的句柄。
 * @internal
 */
export type ScheduledTasksHandle = {
  /** 触发/错过事件的异步流。使用`for await`消费。 */
  events(): AsyncGenerator<ScheduledTaskEvent>
  /**
   * 所有加载任务中最早计划触发的时间戳（ epoch ms），如果没有计划则为null。
   * 用于决定是拆除空闲的代理子进程还是为即将到来的触发保持其温暖。
   */
  getNextFireTime(): number | null
}

/**
 * 监视`<dir>/.claude/scheduled_tasks.json`并在任务触发时产生事件。
 *
 * 获取每个目录的调度器锁（基于PID的活跃度），以便同一目录中的REPL
 * 会话不会重复触发。当信号中止时，释放锁并关闭文件监视器。
 *
 * - `fire` — 满足cron调度的任务。当产生此事件时，一次性任务已经
 *   从文件中删除；重复任务会被重新调度（或如果老化则删除）。
 * - `missed` — 在守护进程关闭时窗口已过的一次性任务。
 *   在初始加载时产生一次；后台删除会在不久后将它们从文件中删除。
 *
 * 适用于在外部拥有调度器并通过`query()`生成代理的守护进程架构；
 * 代理子进程（`-p`模式）不运行自己的调度器。
 *
 * @internal
 */
export function watchScheduledTasks(_opts: {
  dir: string
  signal: AbortSignal
  getJitterConfig?: () => CronJitterConfig
}): ScheduledTasksHandle {
  throw new Error('not implemented')
}

/**
 * 将错过的一次性任务格式化为提示，要求模型在执行前
 * （通过AskUserQuestion）与用户确认。
 * @internal
 */
export function buildMissedTaskNotification(_missed: CronTask[]): string {
  throw new Error('not implemented')
}

/**
 * 在claude.ai上输入的用户消息，从bridge WS中提取。
 * @internal
 */
export type InboundPrompt = {
  content: string | unknown[]
  uuid?: string
}

/**
 * connectRemoteControl的选项。
 * @internal
 */
export type ConnectRemoteControlOptions = {
  dir: string
  name?: string
  workerType?: string
  branch?: string
  gitRepoUrl?: string | null
  getAccessToken: () => string | undefined
  baseUrl: string
  orgUUID: string
  model: string
}

/**
 * 由connectRemoteControl返回的句柄。写入query()的产出，
 * 读取入站提示。有关完整字段文档，请参见src/assistant/daemonBridge.ts。
 * @internal
 */
export type RemoteControlHandle = {
  sessionUrl: string
  environmentId: string
  bridgeSessionId: string
  write(msg: SDKMessage): void
  sendResult(): void
  sendControlRequest(req: unknown): void
  sendControlResponse(res: unknown): void
  sendControlCancelRequest(requestId: string): void
  inboundPrompts(): AsyncGenerator<InboundPrompt>
  controlRequests(): AsyncGenerator<unknown>
  permissionResponses(): AsyncGenerator<unknown>
  onStateChange(
    cb: (
      state: 'ready' | 'connected' | 'reconnecting' | 'failed',
      detail?: string,
    ) => void,
  ): void
  teardown(): Promise<void>
}

/**
 * 从守护进程持有claude.ai远程控制桥接连接。
 *
 * 守护进程在父进程中拥有WebSocket — 如果代理
 * 子进程（通过`query()`生成）崩溃，守护进程会重新生成它，而
 * claude.ai保持相同的会话。与`query.enableRemoteControl`形成对比，
 * 后者将WS放在子进程中（随代理一起死亡）。
 *
 * 通过`write()` + `sendResult()`传递`query()`的产出。将
 * `inboundPrompts()`（用户在claude.ai上输入）读取到`query()`的输入
 * 流中。在本地处理`controlRequests()`（interrupt → abort，set_model
 * → 重新配置）。
 *
 * 跳过`tengu_ccr_bridge`门控和策略限制检查 — @internal
 * 调用者预先有权限。仍然需要OAuth（环境变量或钥匙串）。
 *
 * 在无OAuth或注册失败时返回null。
 *
 * @internal
 */
export async function connectRemoteControl(
  _opts: ConnectRemoteControlOptions,
): Promise<RemoteControlHandle | null> {
  throw new Error('not implemented')
}

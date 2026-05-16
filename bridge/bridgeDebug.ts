import { logForDebugging } from '../utils/debug.js'
import { BridgeFatalError } from './bridgeApi.js'
import type { BridgeApiClient } from './types.js'

/**
 * 仅 ant 的故障注入，用于手动测试桥接恢复路径。
 *
 * 此功能针对的真实故障模式（BQ 2026-03-12，7 天窗口）：
 *   poll 404 not_found_error   — 每周 147K 会话，在 onEnvironmentLost 门控处死亡
 *   ws_closed 1002/1006        — 每周 22K 会话，关闭后僵尸轮询
 *   register  transient failure — 残留：doReconnect 期间网络波动
 *
 * 使用方法：当远程控制连接时，从 REPL 执行 /bridge-kick <subcommand>，
 * 然后跟踪 debug.log 观察恢复机制的反应。
 *
 * 此处的模块级状态是有意的：每个 REPL 进程一个桥接，
 * /bridge-kick 斜杠命令无法以其他方式访问 initBridgeCore 的
 * 闭包，且拆卸时会清除该槽位。
 */

/** 在下一次匹配的 API 调用中注入的一次性故障。 */
type BridgeFault = {
  method:
    | 'pollForWork'
    | 'registerBridgeEnvironment'
    | 'reconnectSession'
    | 'heartbeatWork'
  /** 致命错误通过 handleErrorStatus → BridgeFatalError。
   * 临时错误表现为普通的 axios 拒绝（5xx / 网络）。
   * 恢复代码区分两者：致命 → 拆卸，临时 → 重试/退避。 */
  kind: 'fatal' | 'transient'
  status: number
  errorType?: string
  /** 剩余注入次数。消费时递减；为 0 时移除。 */
  count: number
}

export type BridgeDebugHandle = {
  /** 直接调用传输的永久关闭处理程序。测试
   * ws_closed → reconnectEnvironmentWithSession 升级 (#22148)。 */
  fireClose: (code: number) => void
  /** 调用 reconnectEnvironmentWithSession() — 与 SIGUSR2 相同，
   * 但可从斜杠命令访问。 */
  forceReconnect: () => void
  /** 为指定 API 方法的下 N 次调用队列一个故障。 */
  injectFault: (fault: BridgeFault) => void
  /** 中止容量饱和睡眠，以便注入的轮询故障立即发生，
   * 而不是最多 10 分钟后。 */
  wakePollLoop: () => void
  /** 用于 debug.log  grep 的环境/会话 ID。 */
  describe: () => string
}

let debugHandle: BridgeDebugHandle | null = null
const faultQueue: BridgeFault[] = []

export function registerBridgeDebugHandle(h: BridgeDebugHandle): void {
  debugHandle = h
}

export function clearBridgeDebugHandle(): void {
  debugHandle = null
  faultQueue.length = 0
}

export function getBridgeDebugHandle(): BridgeDebugHandle | null {
  return debugHandle
}

export function injectBridgeFault(fault: BridgeFault): void {
  faultQueue.push(fault)
  logForDebugging(
    `[bridge:debug] Queued fault: ${fault.method} ${fault.kind}/${fault.status}${fault.errorType ? `/${fault.errorType}` : ''} ×${fault.count}`,
  )
}

/**
 * 包装 BridgeApiClient，使每次调用前先检查故障队列。如果队列中有匹配的故障，
 * 则抛出指定的错误而不是继续调用。其他所有操作都委托给真实客户端。
 *
 * 仅在 USER_TYPE === 'ant' 时调用 — 外部构建中零开销。
 */
export function wrapApiForFaultInjection(
  api: BridgeApiClient,
): BridgeApiClient {
  function consume(method: BridgeFault['method']): BridgeFault | null {
    const idx = faultQueue.findIndex(f => f.method === method)
    if (idx === -1) return null
    const fault = faultQueue[idx]!
    fault.count--
    if (fault.count <= 0) faultQueue.splice(idx, 1)
    return fault
  }

  function throwFault(fault: BridgeFault, context: string): never {
    logForDebugging(
      `[bridge:debug] Injecting ${fault.kind} fault into ${context}: status=${fault.status} errorType=${fault.errorType ?? 'none'}`,
    )
    if (fault.kind === 'fatal') {
      throw new BridgeFatalError(
        `[injected] ${context} ${fault.status}`,
        fault.status,
        fault.errorType,
      )
    }
    // 临时错误：模拟 axios 拒绝（5xx / 网络）。错误本身没有 .status 属性 —
    // 这是 catch 块区分错误类型的方式。
    throw new Error(`[injected transient] ${context} ${fault.status}`)
  }

  return {
    ...api,
    async pollForWork(envId, secret, signal, reclaimMs) {
      const f = consume('pollForWork')
      if (f) throwFault(f, 'Poll')
      return api.pollForWork(envId, secret, signal, reclaimMs)
    },
    async registerBridgeEnvironment(config) {
      const f = consume('registerBridgeEnvironment')
      if (f) throwFault(f, 'Registration')
      return api.registerBridgeEnvironment(config)
    },
    async reconnectSession(envId, sessionId) {
      const f = consume('reconnectSession')
      if (f) throwFault(f, 'ReconnectSession')
      return api.reconnectSession(envId, sessionId)
    },
    async heartbeatWork(envId, workId, token) {
      const f = consume('heartbeatWork')
      if (f) throwFault(f, 'Heartbeat')
      return api.heartbeatWork(envId, workId, token)
    },
  }
}

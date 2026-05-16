import { getBridgeDebugHandle } from '../bridge/bridgeDebug.js'
import type { Command } from '../commands.js'
import type { LocalCommandCall } from '../types/command.js'

/**
 * 仅Ant可用: 注入桥接失败状态以手动测试恢复路径。
 *
 *   /bridge-kick close 1002            — 触发ws_closed，代码为1002
 *   /bridge-kick close 1006            — 触发ws_closed，代码为1006
 *   /bridge-kick poll 404              — 下次轮询抛出404/not_found_error
 *   /bridge-kick poll 404 <type>       — 下次轮询抛出404，带有error_type
 *   /bridge-kick poll 401              — 下次轮询抛出401（认证）
 *   /bridge-kick poll transient        — 下次轮询抛出axios风格的拒绝
 *   /bridge-kick register fail         — 下次注册（在doReconnect内部）暂时失败
 *   /bridge-kick register fail 3       — 下次3次注册暂时失败
 *   /bridge-kick register fatal        — 下次注册403（终端）
 *   /bridge-kick reconnect-session fail — POST /bridge/reconnect失败（→ 策略2）
 *   /bridge-kick heartbeat 401         — 下次心跳401（JWT过期）
 *   /bridge-kick reconnect             — 直接调用doReconnect（= SIGUSR2）
 *   /bridge-kick status                — 打印当前桥接状态
 *
 * 工作流程: 连接远程控制，运行子命令，`tail -f debug.log`
 * 并观察[bridge:repl] / [bridge:debug]行的恢复反应。
 *
 * 复合序列 — BQ数据中的故障模式是链，而不是
 * 单个事件。排队故障然后触发：
 *
 *   # #22148 残留: ws_closed → register 暂时故障 → 拆卸?
 *   /bridge-kick register fail 2
 *   /bridge-kick close 1002
 *   → 期望: doReconnect尝试注册，失败，返回false → 拆卸
 *     (展示需要修复的重试间隙)
 *
 *   # 死亡网关: poll 404/not_found_error → onEnvironmentLost是否触发?
 *   /bridge-kick poll 404
 *   → 期望: tengu_bridge_repl_fatal_error（网关死亡 — 147K/周）
 *     修复后: tengu_bridge_repl_env_lost → doReconnect
 */

const USAGE = `/bridge-kick <子命令>
  close <code>              触发ws_closed，带有给定代码（例如 1002）
  poll <status> [type]      下次轮询抛出BridgeFatalError(status, type)
  poll transient            下次轮询抛出axios风格的拒绝（5xx/网络）
  register fail [N]         下次N次注册暂时失败（默认 1）
  register fatal            下次注册403（终端）
  reconnect-session fail    下次POST /bridge/reconnect失败
  heartbeat <status>        下次心跳抛出BridgeFatalError(status)
  reconnect                 直接调用reconnectEnvironmentWithSession
  status                    打印桥接状态`

const call: LocalCommandCall = async args => {
  const h = getBridgeDebugHandle()
  if (!h) {
    return {
      type: 'text',
      value:
        '未注册桥接调试句柄。必须连接远程控制（USER_TYPE=ant）。',
    }
  }

  const [sub, a, b] = args.trim().split(/\s+/)

  switch (sub) {
    case 'close': {
      const code = Number(a)
      if (!Number.isFinite(code)) {
        return { type: 'text', value: `close: 需要数字代码\n${USAGE}` }
      }
      h.fireClose(code)
      return {
        type: 'text',
        value: `已触发传输close(${code})。观看debug.log中的[bridge:repl]恢复。`,
      }
    }

    case 'poll': {
      if (a === 'transient') {
        h.injectFault({
          method: 'pollForWork',
          kind: 'transient',
          status: 503,
          count: 1,
        })
        h.wakePollLoop()
        return {
          type: 'text',
          value:
            '下次轮询将抛出暂时错误（axios拒绝）。轮询循环已唤醒。',
        }
      }
      const status = Number(a)
      if (!Number.isFinite(status)) {
        return {
          type: 'text',
          value: `poll: 需要'transient'或状态代码\n${USAGE}`,
        }
      }
      // 默认使用服务器实际发送的404（BQ验证），
      // 因此`/bridge-kick poll 404`重现真实的147K/周状态。
      const errorType =
        b ?? (status === 404 ? 'not_found_error' : 'authentication_error')
      h.injectFault({
        method: 'pollForWork',
        kind: 'fatal',
        status,
        errorType,
        count: 1,
      })
      h.wakePollLoop()
      return {
        type: 'text',
        value: `下次轮询将抛出BridgeFatalError(${status}, ${errorType})。轮询循环已唤醒。`,
      }
    }

    case 'register': {
      if (a === 'fatal') {
        h.injectFault({
          method: 'registerBridgeEnvironment',
          kind: 'fatal',
          status: 403,
          errorType: 'permission_error',
          count: 1,
        })
        return {
          type: 'text',
          value:
            '下次registerBridgeEnvironment将403。使用close/reconnect触发。',
        }
      }
      const n = Number(b) || 1
      h.injectFault({
        method: 'registerBridgeEnvironment',
        kind: 'transient',
        status: 503,
        count: n,
      })
      return {
        type: 'text',
        value: `下次 ${n} 次registerBridgeEnvironment调用将暂时失败。使用close/reconnect触发。`,
      }
    }

    case 'reconnect-session': {
      h.injectFault({
        method: 'reconnectSession',
        kind: 'fatal',
        status: 404,
        errorType: 'not_found_error',
        count: 2,
      })
      return {
        type: 'text',
        value:
          '下次2次POST /bridge/reconnect调用将404。doReconnect策略1将回退到策略2。',
      }
    }

    case 'heartbeat': {
      const status = Number(a) || 401
      h.injectFault({
        method: 'heartbeatWork',
        kind: 'fatal',
        status,
        errorType: status === 401 ? 'authentication_error' : 'not_found_error',
        count: 1,
      })
      return {
        type: 'text',
        value: `下次心跳将${status}。观察onHeartbeatFatal → 工作状态拆卸。`,
      }
    }

    case 'reconnect': {
      h.forceReconnect()
      return {
        type: 'text',
        value: '已调用reconnectEnvironmentWithSession()。观看debug.log。',
      }
    }

    case 'status': {
      return { type: 'text', value: h.describe() }
    }

    default:
      return { type: 'text', value: USAGE }
  }
}

const bridgeKick = {
  type: 'local',
  name: 'bridge-kick',
  description: '注入桥接失败状态以进行手动恢复测试',
  isEnabled: () => process.env.USER_TYPE === 'ant',
  supportsNonInteractive: false,
  load: () => Promise.resolve({ call }),
} satisfies Command

export default bridgeKick

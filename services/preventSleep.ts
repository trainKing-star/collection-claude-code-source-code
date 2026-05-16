/**
 * 防止 macOS 在 Claude 工作时睡眠。
 *
 * 使用内置的 `caffeinate` 命令创建电源断言，
 * 防止空闲睡眠。这可以在 API 请求和
 * 工具执行期间保持 Mac 清醒，确保长时间运行的操作不会被中断。
 *
 * caffeinate 进程以超时方式启动并定期重启。
 * 这提供了自我修复行为：如果 Node 进程被 SIGKILL 杀死
 *（不会运行清理处理程序），孤立的 caffeinate 将在
 * 超时后自动退出。
 *
 * 仅在 macOS 上运行 - 在其他平台上无操作。
 */
import { type ChildProcess, spawn } from 'child_process'
import { registerCleanup } from '../utils/cleanupRegistry.js'
import { logForDebugging } from '../utils/debug.js'

// Caffeinate 超时时间（秒）。进程在此持续时间后自动退出。
// 我们在过期前重启它以保持持续的睡眠预防。
const CAFFEINATE_TIMEOUT_SECONDS = 300 // 5 分钟

// 重启间隔 - 在 caffeinate 过期前重启。
// 使用 4 分钟，在 5 分钟超时前留出足够的缓冲时间。
const RESTART_INTERVAL_MS = 4 * 60 * 1000

let caffeinateProcess: ChildProcess | null = null
let restartInterval: ReturnType<typeof setInterval> | null = null
let refCount = 0
let cleanupRegistered = false

/**
 * 增加引用计数并在需要时开始防止睡眠。
 * 在开始应该保持 Mac 清醒的工作时调用此函数。
 */
export function startPreventSleep(): void {
  refCount++

  if (refCount === 1) {
    spawnCaffeinate()
    startRestartInterval()
  }
}

/**
 * 减少引用计数，如果没有更多待处理的工作，则允许睡眠。
 * 在工作完成时调用此函数。
 */
export function stopPreventSleep(): void {
  if (refCount > 0) {
    refCount--
  }

  if (refCount === 0) {
    stopRestartInterval()
    killCaffeinate()
  }
}

/**
 * 强制停止防止睡眠，无论引用计数如何。
 * 在退出时使用此函数进行清理。
 */
export function forceStopPreventSleep(): void {
  refCount = 0
  stopRestartInterval()
  killCaffeinate()
}

function startRestartInterval(): void {
  // Only run on macOS
  if (process.platform !== 'darwin') {
    return
  }

  // Already running
  if (restartInterval !== null) {
    return
  }

  restartInterval = setInterval(() => {
    // Only restart if we still need sleep prevention
    if (refCount > 0) {
      logForDebugging('Restarting caffeinate to maintain sleep prevention')
      killCaffeinate()
      spawnCaffeinate()
    }
  }, RESTART_INTERVAL_MS)

  // Don't let the interval keep the Node process alive
  restartInterval.unref()
}

function stopRestartInterval(): void {
  if (restartInterval !== null) {
    clearInterval(restartInterval)
    restartInterval = null
  }
}

function spawnCaffeinate(): void {
  // Only run on macOS
  if (process.platform !== 'darwin') {
    return
  }

  // Already running
  if (caffeinateProcess !== null) {
    return
  }

  // Register cleanup on first use to ensure caffeinate is killed on exit
  if (!cleanupRegistered) {
    cleanupRegistered = true
    registerCleanup(async () => {
      forceStopPreventSleep()
    })
  }

  try {
    // -i: 创建防止空闲睡眠的断言
    //     这是最不激进的选项 - 显示器仍然可以睡眠
    // -t: 超时时间（秒）- caffeinate 在此后自动退出
    //     如果 Node 被 SIGKILL 杀死，这提供了自我修复功能
    caffeinateProcess = spawn(
      'caffeinate',
      ['-i', '-t', String(CAFFEINATE_TIMEOUT_SECONDS)],
      {
        stdio: 'ignore',
      },
    )

    // Don't let caffeinate keep the Node process alive
    caffeinateProcess.unref()

    const thisProc = caffeinateProcess
    caffeinateProcess.on('error', err => {
      logForDebugging(`caffeinate spawn error: ${err.message}`)
      if (caffeinateProcess === thisProc) caffeinateProcess = null
    })

    caffeinateProcess.on('exit', () => {
      if (caffeinateProcess === thisProc) caffeinateProcess = null
    })

    logForDebugging('Started caffeinate to prevent sleep')
  } catch {
    // Silently fail - caffeinate not available or spawn failed
    caffeinateProcess = null
  }
}

function killCaffeinate(): void {
  if (caffeinateProcess !== null) {
    const proc = caffeinateProcess
    caffeinateProcess = null
    try {
      // SIGKILL 用于立即终止 - SIGTERM 可能会延迟
      proc.kill('SIGKILL')
      logForDebugging('Stopped caffeinate, allowing sleep')
    } catch {
      // Process may have already exited
    }
  }
}

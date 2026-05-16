/**
 * 桥接轮询循环的共享容量唤醒原语。
 *
 * replBridge.ts 和 bridgeMain.ts 都需要在"达到容量"时休眠，
 * 但在以下情况提前唤醒：(a) 外部循环信号中止（关闭），
 * 或 (b) 容量释放（会话完成/传输丢失）。此模块
 * 封装了可变的唤醒控制器 + 两个信号合并器，这是两个
 * 轮询循环之前逐字节重复的功能。
 */

export type CapacitySignal = { signal: AbortSignal; cleanup: () => void }

export type CapacityWake = {
  /**
   * 创建一个信号，当外部循环信号或容量唤醒控制器触发时中止。
   * 返回合并的信号和一个清理函数，当睡眠正常解决（无中止）时移除监听器。
   */
  signal(): CapacitySignal
  /**
   * 中止当前的容量睡眠并启动一个新的控制器，使轮询循环立即重新检查新工作。
   */
  wake(): void
}

export function createCapacityWake(outerSignal: AbortSignal): CapacityWake {
  let wakeController = new AbortController()

  function wake(): void {
    wakeController.abort()
    wakeController = new AbortController()
  }

  function signal(): CapacitySignal {
    const merged = new AbortController()
    const abort = (): void => merged.abort()
    if (outerSignal.aborted || wakeController.signal.aborted) {
      merged.abort()
      return { signal: merged.signal, cleanup: () => {} }
    }
    outerSignal.addEventListener('abort', abort, { once: true })
    const capSig = wakeController.signal
    capSig.addEventListener('abort', abort, { once: true })
    return {
      signal: merged.signal,
      cleanup: () => {
        outerSignal.removeEventListener('abort', abort)
        capSig.removeEventListener('abort', abort)
      },
    }
  }

  return { signal, wake }
}

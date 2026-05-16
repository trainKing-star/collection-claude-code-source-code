/**
 * 用于在初始刷新期间控制消息写入的状态机。
 *
 * 当桥接会话启动时，历史消息通过单个 HTTP POST 刷新到服务器。
 * 在该刷新期间，新消息必须排队，以防止它们与历史消息交错到达服务器。
 *
 * 生命周期：
 *   start() → enqueue() 返回 true，项目被排队
 *   end()   → 返回排队项目以进行排空，enqueue() 返回 false
 *   drop()  → 丢弃排队项目（永久传输关闭）
 *   deactivate() → 清除活动标志而不丢弃项目
 *                   （传输替换 — 新传输将排空）
 */
export class FlushGate<T> {
  private _active = false
  private _pending: T[] = []

  get active(): boolean {
    return this._active
  }

  get pendingCount(): number {
    return this._pending.length
  }

  /** 将刷新标记为进行中。enqueue() 将开始排队项目。 */
  start(): void {
    this._active = true
  }

  /**
   * 结束刷新并返回任何排队项目以进行排空。
   * 调用者负责发送返回的项目。
   */
  end(): T[] {
    this._active = false
    return this._pending.splice(0)
  }

  /**
   * 如果刷新处于活动状态，排队项目并返回 true。
   * 如果刷新不处于活动状态，返回 false（调用者应直接发送）。
   */
  enqueue(...items: T[]): boolean {
    if (!this._active) return false
    this._pending.push(...items)
    return true
  }

  /**
   * 丢弃所有排队项目（永久传输关闭）。
   * 返回丢弃的项目数量。
   */
  drop(): number {
    this._active = false
    const count = this._pending.length
    this._pending.length = 0
    return count
  }

  /**
   * 清除活动标志而不丢弃排队项目。
   * 在传输被替换时使用（onWorkReceived）— 新传输的刷新将排空待处理项目。
   */
  deactivate(): void {
    this._active = false
  }
}

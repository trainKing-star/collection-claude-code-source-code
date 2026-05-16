import { createStore } from '../../state/store.js'

/**
 * 跟踪是否应该抑制"距离自动压缩还有多少上下文"警告。
 * 我们在成功压缩后立即抑制，因为在下次API响应之前我们没有准确的
 * 令牌计数。
 */
export const compactWarningStore = createStore<boolean>(false)

/** 抑制压缩警告。在成功压缩后调用。 */
export function suppressCompactWarning(): void {
  compactWarningStore.setState(() => true)
}

/** 清除压缩警告抑制。在新的压缩尝试开始时调用。 */
export function clearCompactWarningSuppression(): void {
  compactWarningStore.setState(() => false)
}

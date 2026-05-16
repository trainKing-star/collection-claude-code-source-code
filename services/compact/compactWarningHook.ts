import { useSyncExternalStore } from 'react'
import { compactWarningStore } from './compactWarningState.js'

/**
 * React钩子，用于订阅压缩警告抑制状态。
 *
 * 位于其自己的文件中，以便compactWarningState.ts保持无React：
 * microCompact.ts导入纯状态函数，将React拉入
 * 该模块图会将其拖入打印模式启动路径。
 */
export function useCompactWarningSuppression(): boolean {
  return useSyncExternalStore(
    compactWarningStore.subscribe,
    compactWarningStore.getState,
  )
}

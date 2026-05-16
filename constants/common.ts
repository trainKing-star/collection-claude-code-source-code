import memoize from 'lodash-es/memoize.js'

// 确保你获得ISO格式的本地日期
export function getLocalISODate(): string {
  // 检查是否有仅内部使用的日期覆盖
  if (process.env.CLAUDE_CODE_OVERRIDE_DATE) {
    return process.env.CLAUDE_CODE_OVERRIDE_DATE
  }

  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

// 记忆化处理以确保提示缓存稳定性 — 在会话开始时捕获一次日期。
// 主要交互路径通过context.ts中的memoize(getUserContext)获得此行为；
// 简单模式(--bare)每次请求都会调用getSystemPrompt，需要
// 显式记忆化的日期以避免在午夜时分破坏缓存前缀。
// 当午夜到来时，getDateChangeAttachments会在尾部追加新日期
// （尽管简单模式禁用了附件，所以这里的权衡是：
// 午夜后日期过时 vs. ~整个对话缓存破坏 — 选择过时）。
export const getSessionStartDate = memoize(getLocalISODate)

// 返回用户本地时区的"Month YYYY"（例如"February 2026"）。
// 每月变化，而非每天 — 用于工具提示以最小化缓存破坏。
export function getLocalMonthYear(): string {
  const date = process.env.CLAUDE_CODE_OVERRIDE_DATE
    ? new Date(process.env.CLAUDE_CODE_OVERRIDE_DATE)
    : new Date()
  return date.toLocaleString('en-US', { month: 'long', year: 'numeric' })
}

/**
 * 与工具结果大小限制相关的常量
 */

/**
 * 工具结果在持久化到磁盘之前的默认最大字符大小。
 * 当超过此限制时，结果会保存到文件中，模型会收到
 * 带有文件路径的预览，而不是完整内容。
 *
 * 个别工具可能会声明较低的maxResultSizeChars，但此常量
 * 作为系统范围的上限，无论工具如何声明。
 */
export const DEFAULT_MAX_RESULT_SIZE_CHARS = 50_000

/**
 * 工具结果的最大令牌大小。
 * 基于对工具结果大小的分析，我们将其设置为合理的上限
 * 以防止过大的工具结果消耗过多的上下文。
 *
 * 这大约是400KB的文本（假设每个令牌约4字节）。
 */
export const MAX_TOOL_RESULT_TOKENS = 100_000

/**
 * 用于从字节大小计算令牌计数的每令牌字节估计值。
 * 这是一个保守估计 - 实际令牌计数可能会有所不同。
 */
export const BYTES_PER_TOKEN = 4

/**
 * 工具结果的最大字节大小（从令牌限制派生）。
 */
export const MAX_TOOL_RESULT_BYTES = MAX_TOOL_RESULT_TOKENS * BYTES_PER_TOKEN

/**
 * 单个用户消息（一回合的并行工具结果批次）中tool_result块的默认最大聚合字符大小。
 * 当消息的块一起超过此限制时，该消息中最大的块
 * 会被持久化到磁盘并替换为预览，直到低于预算。
 * 消息是独立评估的 — 一回合中的150K结果和
 * 下一回合中的150K结果都不会被处理。
 *
 * 这可以防止N个并行工具各自达到每工具上限并
 * 集体产生例如10 × 40K = 400K的一回合用户消息。
 *
 * 可通过GrowthBook标志tengu_hawthorn_window在运行时覆盖 — 请参见
 * toolResultStorage.ts中的getPerMessageBudgetLimit()。
 */
export const MAX_TOOL_RESULTS_PER_MESSAGE_CHARS = 200_000

/**
 * 紧凑视图中工具摘要字符串的最大字符长度。
 * 由getToolUseSummary()实现用于截断长输入
 * 以在分组代理渲染中显示。
 */
export const TOOL_SUMMARY_MAX_LENGTH = 50

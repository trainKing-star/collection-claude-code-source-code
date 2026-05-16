/**
 * 用于在生产环境中跟踪错误来源的错误ID。
 * 这些ID是混淆的标识符，帮助我们追踪
 * 哪个logError()调用生成了错误。
 *
 * 这些错误以单独的const导出形式表示，以实现最佳
 * 死代码消除（外部构建只会看到数字）。
 *
 * 添加新错误类型：
 * 1. 基于Next ID添加一个const。
 * 2. 递增Next ID。
 * Next ID: 346
 */

export const E_TOOL_USE_SUMMARY_GENERATION_FAILED = 344

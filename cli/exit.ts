/**
 * 子命令处理程序的 CLI 退出辅助函数。
 *
 * 整合了在 `claude mcp *` / `claude plugin *` 处理程序中
 * 被复制粘贴约 60 次的 4-5 行 "print + lint-suppress + exit" 块。
 * `: never` 返回类型让 TypeScript 在调用点缩小控制流范围，
 * 无需尾随 `return`。
 */
/* eslint-disable custom-rules/no-process-exit -- centralized CLI exit point */

// `return undefined as never`（不是退出后抛出）— 测试会监视
// process.exit 并让它返回。调用点写 `return cliError(...)`
// 后续代码会在模拟下解引用被缩小的值。
// cliError 使用 console.error（测试监视 console.error）；cliOk 使用
// process.stdout.write（测试监视 process.stdout.write — Bun 的 console.log
// 不会通过被监视的 process.stdout.write 路由）。

/** 将错误消息写入 stderr（如果提供）并以代码 1 退出。 */
export function cliError(msg?: string): never {
  // biome-ignore lint/suspicious/noConsole: centralized CLI error output
  if (msg) console.error(msg)
  process.exit(1)
  return undefined as never
}

/** 将消息写入 stdout（如果提供）并以代码 0 退出。 */
export function cliOk(msg?: string): never {
  if (msg) process.stdout.write(msg + '\n')
  process.exit(0)
  return undefined as never
}

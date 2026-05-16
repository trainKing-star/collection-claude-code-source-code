// SDK 核心类型 - SDK 消费者和 SDK 构建者都使用的通用可序列化类型。
//
// 类型是从 coreSchemas.ts 中的 Zod 模式生成的。
// 修改类型的步骤：
// 1. 编辑 coreSchemas.ts 中的 Zod 模式
// 2. 运行：bun scripts/generate-sdk-types.ts
//
// 模式在 coreSchemas.ts 中可用于运行时验证，但不是
// 公共 API 的一部分。

// 为 SDK 消费者重新导出沙盒类型
export type {
  SandboxFilesystemConfig,
  SandboxIgnoreViolations,
  SandboxNetworkConfig,
  SandboxSettings,
} from '../sandboxTypes.js'
// 重新导出所有生成的类型
export * from './coreTypes.generated.js'

// 重新导出无法表示为 Zod 模式的实用类型
export type { NonNullableUsage } from './sdkUtilityTypes.js'

// 运行时使用的常量数组
export const HOOK_EVENTS = [
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
  'Notification',
  'UserPromptSubmit',
  'SessionStart',
  'SessionEnd',
  'Stop',
  'StopFailure',
  'SubagentStart',
  'SubagentStop',
  'PreCompact',
  'PostCompact',
  'PermissionRequest',
  'PermissionDenied',
  'Setup',
  'TeammateIdle',
  'TaskCreated',
  'TaskCompleted',
  'Elicitation',
  'ElicitationResult',
  'ConfigChange',
  'WorktreeCreate',
  'WorktreeRemove',
  'InstructionsLoaded',
  'CwdChanged',
  'FileChanged',
] as const

export const EXIT_REASONS = [
  'clear',
  'resume',
  'logout',
  'prompt_input_exit',
  'other',
  'bypass_permissions_disabled',
] as const

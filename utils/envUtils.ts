import memoize from 'lodash-es/memoize.js'
import { homedir } from 'os'
import { join } from 'path'

// 已 memoize：150+ 调用者，许多在热路径上。以 CLAUDE_CONFIG_DIR 为键，以便
// 更改环境变量的测试可以获得新值，而无需显式 cache.clear。
export const getClaudeConfigHomeDir = memoize(
  (): string => {
    return (
      process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude')
    ).normalize('NFC')
  },
  () => process.env.CLAUDE_CONFIG_DIR,
)

export function getTeamsDir(): string {
  return join(getClaudeConfigHomeDir(), 'teams')
}

/**
 * 检查 NODE_OPTIONS 是否包含特定标志。
 * 按空白分割并检查精确匹配以避免误报。
 */
export function hasNodeOption(flag: string): boolean {
  const nodeOptions = process.env.NODE_OPTIONS
  if (!nodeOptions) {
    return false
  }
  return nodeOptions.split(/\s+/).includes(flag)
}

export function isEnvTruthy(envVar: string | boolean | undefined): boolean {
  if (!envVar) return false
  if (typeof envVar === 'boolean') return envVar
  const normalizedValue = envVar.toLowerCase().trim()
  return ['1', 'true', 'yes', 'on'].includes(normalizedValue)
}

export function isEnvDefinedFalsy(
  envVar: string | boolean | undefined,
): boolean {
  if (envVar === undefined) return false
  if (typeof envVar === 'boolean') return !envVar
  if (!envVar) return false
  const normalizedValue = envVar.toLowerCase().trim()
  return ['0', 'false', 'no', 'off'].includes(normalizedValue)
}

/**
 * --bare / CLAUDE_CODE_SIMPLE — 跳过钩子、LSP、插件同步、技能目录遍历、
 * 归因、后台预取以及所有钥匙串/凭证读取。
 * 身份验证严格使用 ANTHROPIC_API_KEY 环境变量或来自 --settings 的 apiKeyHelper。
 * 显式 CLI 标志（--plugin-dir、--add-dir、--mcp-config）仍然被尊重。
 * 整个代码库中有约 30 个门控。
 *
 * 直接检查 argv（除了环境变量），因为几个门控
 * 在 main.tsx 的 action 处理程序从 --bare 设置 CLAUDE_CODE_SIMPLE=1 之前运行
 * — 特别是 main.tsx 顶层的 startKeychainPrefetch()。
 */
export function isBareMode(): boolean {
  return (
    isEnvTruthy(process.env.CLAUDE_CODE_SIMPLE) ||
    process.argv.includes('--bare')
  )
}

/**
 * 将环境变量字符串数组解析为键值对象
 * @param envVars KEY=VALUE 格式的字符串数组
 * @returns 带有键值对的对象
 */
export function parseEnvVars(
  rawEnvArgs: string[] | undefined,
): Record<string, string> {
  const parsedEnv: Record<string, string> = {}

  // 解析单个环境变量
  if (rawEnvArgs) {
    for (const envStr of rawEnvArgs) {
      const [key, ...valueParts] = envStr.split('=')
      if (!key || valueParts.length === 0) {
        throw new Error(
          `Invalid environment variable format: ${envStr}, environment variables should be added as: -e KEY1=value1 -e KEY2=value2`,
        )
      }
      parsedEnv[key] = valueParts.join('=')
    }
  }
  return parsedEnv
}

/**
 * 获取 AWS 区域，默认值作为回退
 * 匹配 Anthropic Bedrock SDK 的区域行为
 */
export function getAWSRegion(): string {
  return process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1'
}

/**
 * 获取默认的 Vertex AI 区域
 */
export function getDefaultVertexRegion(): string {
  return process.env.CLOUD_ML_REGION || 'us-east5'
}

/**
 * 检查 bash 命令是否应该保持项目工作目录（每个命令后重置为原始目录）
 * @returns 如果 CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR 设置为真值，则返回 true
 */
export function shouldMaintainProjectWorkingDir(): boolean {
  return isEnvTruthy(process.env.CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR)
}

/**
 * 检查是否在 Homespace（ant 内部云环境）上运行
 */
export function isRunningOnHomespace(): boolean {
  return (
    process.env.USER_TYPE === 'ant' &&
    isEnvTruthy(process.env.COO_RUNNING_ON_HOMESPACE)
  )
}

/**
 * 保守检查 Claude Code 是否在受保护的（特权或 ASL3+）COO 命名空间或集群内运行。
 *
 * 保守意味着：当信号模棱两可时，假设受保护。我们宁愿过度报告受保护使用情况，也不愿错过它。
 * 不受保护的环境包括 homespace、开放允许列表中的命名空间，以及完全没有 k8s/COO 信号的环境
 *（笔记本电脑/本地开发）。
 *
 * 用于遥测以测量敏感环境中的自动模式使用情况。
 */
export function isInProtectedNamespace(): boolean {
  // USER_TYPE 是构建时 --define 的；在外部构建中，此块被
  // DCE 掉，因此 require() 和命名空间允许列表永远不会出现在 bundle 中。
  if (process.env.USER_TYPE === 'ant') {
    /* eslint-disable @typescript-eslint/no-require-imports */
    return (
      require('./protectedNamespace.js') as typeof import('./protectedNamespace.js')
    ).checkProtectedNamespace()
    /* eslint-enable @typescript-eslint/no-require-imports */
  }
  return false
}

// @[MODEL LAUNCH]: 为新模型添加 Vertex 区域覆盖环境变量。
/**
 * 模型前缀 → Vertex 区域覆盖的环境变量。
 * 顺序很重要：更具体的前缀必须排在不太具体的前缀之前
 *（例如，'claude-opus-4-1' 在 'claude-opus-4' 之前）。
 */
const VERTEX_REGION_OVERRIDES: ReadonlyArray<[string, string]> = [
  ['claude-haiku-4-5', 'VERTEX_REGION_CLAUDE_HAIKU_4_5'],
  ['claude-3-5-haiku', 'VERTEX_REGION_CLAUDE_3_5_HAIKU'],
  ['claude-3-5-sonnet', 'VERTEX_REGION_CLAUDE_3_5_SONNET'],
  ['claude-3-7-sonnet', 'VERTEX_REGION_CLAUDE_3_7_SONNET'],
  ['claude-opus-4-1', 'VERTEX_REGION_CLAUDE_4_1_OPUS'],
  ['claude-opus-4', 'VERTEX_REGION_CLAUDE_4_0_OPUS'],
  ['claude-sonnet-4-6', 'VERTEX_REGION_CLAUDE_4_6_SONNET'],
  ['claude-sonnet-4-5', 'VERTEX_REGION_CLAUDE_4_5_SONNET'],
  ['claude-sonnet-4', 'VERTEX_REGION_CLAUDE_4_0_SONNET'],
]

/**
 * 获取特定模型的 Vertex AI 区域。
 * 不同的模型可能在不同的区域可用。
 */
export function getVertexRegionForModel(
  model: string | undefined,
): string | undefined {
  if (model) {
    const match = VERTEX_REGION_OVERRIDES.find(([prefix]) =>
      model.startsWith(prefix),
    )
    if (match) {
      return process.env[match[1]] || getDefaultVertexRegion()
    }
  }
  return getDefaultVertexRegion()
}

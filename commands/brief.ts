import { feature } from 'bun:bundle'
import { z } from 'zod/v4'
import { getKairosActive, setUserMsgOptIn } from '../bootstrap/state.js'
import { getFeatureValue_CACHED_MAY_BE_STALE } from '../services/analytics/growthbook.js'
import {
  type AnalyticsMetadata_I_VERIFIED_THIS_IS_NOT_CODE_OR_FILEPATHS,
  logEvent,
} from '../services/analytics/index.js'
import type { ToolUseContext } from '../Tool.js'
import { isBriefEntitled } from '../tools/BriefTool/BriefTool.js'
import { BRIEF_TOOL_NAME } from '../tools/BriefTool/prompt.js'
import type {
  Command,
  LocalJSXCommandContext,
  LocalJSXCommandOnDone,
} from '../types/command.js'
import { lazySchema } from '../utils/lazySchema.js'

// Zod 防止GB推送时的错误（与pollConfig.ts /
// cronScheduler.ts相同的模式）。格式错误的配置会完全回退到DEFAULT_BRIEF_CONFIG
// 而不是部分信任。
const briefConfigSchema = lazySchema(() =>
  z.object({
    enable_slash_command: z.boolean(),
  }),
)
type BriefConfig = z.infer<ReturnType<typeof briefConfigSchema>>

const DEFAULT_BRIEF_CONFIG: BriefConfig = {
  enable_slash_command: false,
}

// 无TTL — 此门控制斜杠命令的*可见性*，而非终止开关。
// CACHED_MAY_BE_STALE仍有一次后台更新翻转（第一次调用启动
// 获取；第二次调用看到新鲜值），但之后没有额外的翻转。
// 工具可用性门（isBriefEnabled中的tengu_kairos_brief）保持其
// 5分钟TTL，因为它是一个终止开关。
function getBriefConfig(): BriefConfig {
  const raw = getFeatureValue_CACHED_MAY_BE_STALE<unknown>(
    'tengu_kairos_brief_config',
    DEFAULT_BRIEF_CONFIG,
  )
  const parsed = briefConfigSchema().safeParse(raw)
  return parsed.success ? parsed.data : DEFAULT_BRIEF_CONFIG
}

const brief = {
  type: 'local-jsx',
  name: 'brief',
  description: '切换仅简要模式',
  isEnabled: () => {
    if (feature('KAIROS') || feature('KAIROS_BRIEF')) {
      return getBriefConfig().enable_slash_command
    }
    return false
  },
  immediate: true,
  load: () =>
    Promise.resolve({
      async call(
        onDone: LocalJSXCommandOnDone,
        context: ToolUseContext & LocalJSXCommandContext,
      ): Promise<React.ReactNode> {
        const current = context.getAppState().isBriefOnly
        const newState = !current

        // 权限检查仅控制开启转换 — 关闭总是
        // 允许的，因此GB门在会话中期翻转的用户不会卡住。
        if (newState && !isBriefEntitled()) {
          logEvent('tengu_brief_mode_toggled', {
            enabled: false,
            gated: true,
            source:
              'slash_command' as AnalyticsMetadata_I_VERIFIED_THIS_IS_NOT_CODE_OR_FILEPATHS,
          })
          onDone('您的账户未启用简要工具', {
            display: 'system',
          })
          return null
        }

        // 双向：userMsgOptIn跟踪isBriefOnly，以便工具在
        // 简要模式开启时完全可用。这会在每次切换时使提示缓存失效
        // （工具列表更改），但过时的工具列表更糟 —
        // 当在会话中期启用/brief时，模型之前没有工具，
        // 发出的纯文本会被过滤器隐藏。
        setUserMsgOptIn(newState)

        context.setAppState(prev => {
          if (prev.isBriefOnly === newState) return prev
          return { ...prev, isBriefOnly: newState }
        })

        logEvent('tengu_brief_mode_toggled', {
          enabled: newState,
          gated: false,
          source:
            'slash_command' as AnalyticsMetadata_I_VERIFIED_THIS_IS_NOT_CODE_OR_FILEPATHS,
        })

        // 仅工具列表更改在会话中期的信号不够强
        // （模型可能因惯性继续发出纯文本，或继续调用
        // 刚刚消失的工具）。在下一轮的上下文中注入明确的提醒，
        // 使转换明确无误。
        // 当Kairos激活时跳过：isBriefEnabled()在
        // getKairosActive()上短路，因此工具实际上从未离开列表，
        // 并且Kairos系统提示已经强制要求SendUserMessage。
        // 内联<system-reminder>包装 — 从
        // utils/messages.ts导入wrapInSystemReminder会通过此模块的导入链
        // 将constants/xml.ts拉入桥接SDK bundle，触发排除字符串检查。
        const metaMessages = getKairosActive()
          ? undefined
          : [
              `<system-reminder>\n${
                newState
                  ? `简要模式现已启用。使用${BRIEF_TOOL_NAME}工具进行所有面向用户的输出 — 其外的纯文本对用户隐藏。`
                  : `简要模式现已禁用。${BRIEF_TOOL_NAME}工具不再可用 — 请用纯文本回复。`
              }\n</system-reminder>`,
            ]

        onDone(
          newState ? '已启用仅简要模式' : '已禁用仅简要模式',
          { display: 'system', metaMessages },
        )
        return null
      },
    }),
} satisfies Command

export default brief

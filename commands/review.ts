import type { ContentBlockParam } from '@anthropic-ai/sdk/resources/messages.js'
import type { Command } from '../commands.js'
import { isUltrareviewEnabled } from './review/ultrareviewEnabled.js'

// Legal wants the explicit surface name plus a docs link visible before the
// user triggers, so the description carries "Claude Code on the web" + URL.
const CCR_TERMS_URL = 'https://code.claude.com/docs/en/claude-code-on-the-web'

const LOCAL_REVIEW_PROMPT = (args: string) => `
      你是一位专家代码审查员。请按照以下步骤操作：

      1. 如果参数中未提供 PR 编号，运行 \`gh pr list\` 显示打开的 PR
      2. 如果提供了 PR 编号，运行 \`gh pr view <number>\` 获取 PR 详情
      3. 运行 \`gh pr diff <number>\` 获取差异
      4. 分析更改并提供全面的代码审查，包括：
         - PR 所做内容的概述
         - 代码质量和风格分析
         - 具体的改进建议
         - 任何潜在问题或风险

      保持审查简洁但全面。关注：
      - 代码正确性
      - 遵循项目约定
      - 性能影响
      - 测试覆盖
      - 安全考虑

      使用清晰的部分和要点格式化你的审查。

      PR 编号：${args}
    `

const review: Command = {
  type: 'prompt',
  name: 'review',
  description: 'Review a pull request',
  progressMessage: 'reviewing pull request',
  contentLength: 0,
  source: 'builtin',
  async getPromptForCommand(args): Promise<ContentBlockParam[]> {
    return [{ type: 'text', text: LOCAL_REVIEW_PROMPT(args) }]
  },
}

// /ultrareview is the ONLY entry point to the remote bughunter path —
// /review stays purely local. local-jsx type renders the overage permission
// dialog when free reviews are exhausted.
const ultrareview: Command = {
  type: 'local-jsx',
  name: 'ultrareview',
  description: `~10–20 min · Finds and verifies bugs in your branch. Runs in Claude Code on the web. See ${CCR_TERMS_URL}`,
  isEnabled: () => isUltrareviewEnabled(),
  load: () => import('./review/ultrareviewCommand.js'),
}

export default review
export { ultrareview }

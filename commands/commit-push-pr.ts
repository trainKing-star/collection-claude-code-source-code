import type { Command } from '../commands.js'
import {
  getAttributionTexts,
  getEnhancedPRAttribution,
} from '../utils/attribution.js'
import { getDefaultBranch } from '../utils/git.js'
import { executeShellCommandsInPrompt } from '../utils/promptShellExecution.js'
import { getUndercoverInstructions, isUndercover } from '../utils/undercover.js'

const ALLOWED_TOOLS = [
  'Bash(git checkout --branch:*)',
  'Bash(git checkout -b:*)',
  'Bash(git add:*)',
  'Bash(git status:*)',
  'Bash(git push:*)',
  'Bash(git commit:*)',
  'Bash(gh pr create:*)',
  'Bash(gh pr edit:*)',
  'Bash(gh pr view:*)',
  'Bash(gh pr merge:*)',
  'ToolSearch',
  'mcp__slack__send_message',
  'mcp__claude_ai_Slack__slack_send_message',
]

function getPromptContent(
  defaultBranch: string,
  prAttribution?: string,
): string {
  const { commit: commitAttribution, pr: defaultPrAttribution } =
    getAttributionTexts()
  // Use provided PR attribution or fall back to default
  const effectivePrAttribution = prAttribution ?? defaultPrAttribution
  const safeUser = process.env.SAFEUSER || ''
  const username = process.env.USER || ''

  let prefix = ''
  let reviewerArg = ' 和 `--reviewer anthropics/claude-code`'
  let addReviewerArg = '（并添加 `--add-reviewer anthropics/claude-code`）'
  let changelogSection = `

## 变更日志
<!-- CHANGELOG:START -->
[如果此PR包含面向用户的更改，请在此处添加变更日志条目。否则，删除此部分。]
<!-- CHANGELOG:END -->`
  let slackStep = `

5. 创建/更新PR后，检查用户的CLAUDE.md是否提到发布到Slack频道。如果提到，使用ToolSearch搜索"slack send message"工具。如果ToolSearch找到Slack工具，询问用户是否希望您将PR URL发布到相关的Slack频道。只有在用户确认后才发布。如果ToolSearch返回无结果或错误，静默跳过此步骤—不要提及失败，不要尝试变通方法，不要尝试替代方法。`
  if (process.env.USER_TYPE === 'ant' && isUndercover()) {
    prefix = getUndercoverInstructions() + '\n'
    reviewerArg = ''
    addReviewerArg = ''
    changelogSection = ''
    slackStep = ''
  }

  return `${prefix}## 上下文

- \`SAFEUSER\`: ${safeUser}
- \`whoami\`: ${username}
- \`git status\`: !\`git status\`
- \`git diff HEAD\`: !\`git diff HEAD\`
- \`git branch --show-current\`: !\`git branch --show-current\`
- \`git diff ${defaultBranch}...HEAD\`: !\`git diff ${defaultBranch}...HEAD\`
- \`gh pr view --json number 2>/dev/null || true\`: !\`gh pr view --json number 2>/dev/null || true\`

## Git安全协议

- 永远不要更新git配置
- 永远不要运行破坏性/不可逆的git命令（如push --force、hard reset等），除非用户明确要求
- 永远不要跳过钩子（--no-verify、--no-gpg-sign等），除非用户明确要求
- 永远不要强制推送到main/master，如果用户要求，警告用户
- 不要提交可能包含机密的文件（.env、credentials.json等）
- 永远不要使用带有-i标志的git命令（如git rebase -i或git add -i），因为它们需要交互式输入，不受支持

## 你的任务

分析将包含在拉取请求中的所有更改，确保查看所有相关提交（不仅仅是最新提交，而是从上面的git diff ${defaultBranch}...HEAD输出中所有将包含在拉取请求中的提交）。

基于上述更改：
1. 如果在${defaultBranch}上，创建一个新分支（使用上面上下文中的SAFEUSER作为分支名前缀，如果SAFEUSER为空则使用whoami，例如\`username/feature-name\`）
2. 使用heredoc语法创建一个带有适当消息的单个提交${commitAttribution ? `，以下面示例中显示的归因文本结尾` : ''}：
\`\`\`
git commit -m "$(cat <<'EOF'
提交消息在此。${commitAttribution ? `\n\n${commitAttribution}` : ''}
EOF
)"
\`\`\`
3. 将分支推送到origin
4. 如果此分支已存在PR（检查上面的gh pr view输出），使用\`gh pr edit\`更新PR标题和正文以反映当前差异${addReviewerArg}。否则，使用\`gh pr create\`创建拉取请求，正文使用heredoc语法${reviewerArg}。
   - 重要：保持PR标题简短（少于70个字符）。使用正文提供详细信息。
\`\`\`
gh pr create --title "简短描述性标题" --body "$(cat <<'EOF'
## 摘要
<1-3个要点>

## 测试计划
[测试拉取请求的TODO项目的项目符号markdown清单...]${changelogSection}${effectivePrAttribution ? `\n\n${effectivePrAttribution}` : ''}
EOF
)"
\`\`\`

你有能力在单个响应中调用多个工具。你必须在单个消息中完成上述所有操作。${slackStep}

完成后返回PR URL，以便用户可以看到它。`
}

const command = {
  type: 'prompt',
  name: 'commit-push-pr',
  description: '提交、推送并打开PR',
  allowedTools: ALLOWED_TOOLS,
  get contentLength() {
    // 使用'main'作为内容长度计算的估计值
    return getPromptContent('main').length
  },
  progressMessage: '创建提交和PR',
  source: 'builtin',
  async getPromptForCommand(args, context) {
    // 获取默认分支和增强的PR归因
    const [defaultBranch, prAttribution] = await Promise.all([
      getDefaultBranch(),
      getEnhancedPRAttribution(context.getAppState),
    ])
    let promptContent = getPromptContent(defaultBranch, prAttribution)

    // 如果提供了参数，附加用户指令
    const trimmedArgs = args?.trim()
    if (trimmedArgs) {
      promptContent += `\n\n## 用户的附加指令\n\n${trimmedArgs}`
    }

    const finalContent = await executeShellCommandsInPrompt(
      promptContent,
      {
        ...context,
        getAppState() {
          const appState = context.getAppState()
          return {
            ...appState,
            toolPermissionContext: {
              ...appState.toolPermissionContext,
              alwaysAllowRules: {
                ...appState.toolPermissionContext.alwaysAllowRules,
                command: ALLOWED_TOOLS,
              },
            },
          }
        },
      },
      '/commit-push-pr',
    )

    return [{ type: 'text', text: finalContent }]
  },
} satisfies Command

export default command

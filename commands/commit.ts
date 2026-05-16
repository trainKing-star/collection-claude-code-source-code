import type { Command } from '../commands.js'
import { getAttributionTexts } from '../utils/attribution.js'
import { executeShellCommandsInPrompt } from '../utils/promptShellExecution.js'
import { getUndercoverInstructions, isUndercover } from '../utils/undercover.js'

const ALLOWED_TOOLS = [
  'Bash(git add:*)',
  'Bash(git status:*)',
  'Bash(git commit:*)',
]

function getPromptContent(): string {
  const { commit: commitAttribution } = getAttributionTexts()

  let prefix = ''
  if (process.env.USER_TYPE === 'ant' && isUndercover()) {
    prefix = getUndercoverInstructions() + '\n'
  }

  return `${prefix}## 上下文

- 当前git状态: !\`git status\`
- 当前git差异（已暂存和未暂存的更改）: !\`git diff HEAD\`
- 当前分支: !\`git branch --show-current\`
- 最近的提交: !\`git log --oneline -10\`

## Git安全协议

- 永远不要更新git配置
- 永远不要跳过钩子（--no-verify、--no-gpg-sign等），除非用户明确要求
- 关键：始终创建新提交。永远不要使用git commit --amend，除非用户明确要求
- 不要提交可能包含机密的文件（.env、credentials.json等）。如果用户明确要求提交这些文件，警告用户
- 如果没有要提交的更改（即没有未跟踪的文件和没有修改），不要创建空提交
- 永远不要使用带有-i标志的git命令（如git rebase -i或git add -i），因为它们需要交互式输入，不受支持

## 你的任务

基于上述更改，创建一个git提交：

1. 分析所有已暂存的更改并起草提交消息：
   - 查看上面的最近提交，以遵循此存储库的提交消息风格
   - 总结更改的性质（新功能、增强、错误修复、重构、测试、文档等）
   - 确保消息准确反映更改及其目的（即"add"表示全新功能，"update"表示对现有功能的增强，"fix"表示错误修复等）
   - 起草一个简洁（1-2句话）的提交消息，关注"为什么"而不是"什么"

2. 暂存相关文件并使用HEREDOC语法创建提交：
\`\`\`
git commit -m "$(cat <<'EOF'\n提交消息在此。${commitAttribution ? `\n\n${commitAttribution}` : ''}\nEOF\n)"\n\`\`\`

你有能力在单个响应中调用多个工具。使用单个消息暂存并创建提交。不要使用任何其他工具或做任何其他事情。除了这些工具调用外，不要发送任何其他文本或消息。`
}

const command = {
  type: 'prompt',
  name: 'commit',
  description: '创建git提交',
  allowedTools: ALLOWED_TOOLS,
  contentLength: 0, // 动态内容
  progressMessage: '创建提交',
  source: 'builtin',
  async getPromptForCommand(_args, context) {
    const promptContent = getPromptContent()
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
      '/commit',
    )

    return [{ type: 'text', text: finalContent }]
  },
} satisfies Command

export default command

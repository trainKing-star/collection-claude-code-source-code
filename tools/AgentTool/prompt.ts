import { getFeatureValue_CACHED_MAY_BE_STALE } from '../../services/analytics/growthbook.js'
import { getSubscriptionType } from '../../utils/auth.js'
import { hasEmbeddedSearchTools } from '../../utils/embeddedTools.js'
import { isEnvDefinedFalsy, isEnvTruthy } from '../../utils/envUtils.js'
import { isTeammate } from '../../utils/teammate.js'
import { isInProcessTeammate } from '../../utils/teammateContext.js'
import { FILE_READ_TOOL_NAME } from '../FileReadTool/prompt.js'
import { FILE_WRITE_TOOL_NAME } from '../FileWriteTool/prompt.js'
import { GLOB_TOOL_NAME } from '../GlobTool/prompt.js'
import { SEND_MESSAGE_TOOL_NAME } from '../SendMessageTool/constants.js'
import { AGENT_TOOL_NAME } from './constants.js'
import { isForkSubagentEnabled } from './forkSubagent.js'
import type { AgentDefinition } from './loadAgentsDir.js'

function getToolsDescription(agent: AgentDefinition): string {
  const { tools, disallowedTools } = agent
  const hasAllowlist = tools && tools.length > 0
  const hasDenylist = disallowedTools && disallowedTools.length > 0

  if (hasAllowlist && hasDenylist) {
    // 两者都定义：通过拒绝列表过滤允许列表以匹配运行时行为
    const denySet = new Set(disallowedTools)
    const effectiveTools = tools.filter(t => !denySet.has(t))
    if (effectiveTools.length === 0) {
      return 'None'
    }
    return effectiveTools.join(', ')
  } else if (hasAllowlist) {
    // 仅允许列表：显示可用的特定工具
    return tools.join(', ')
  } else if (hasDenylist) {
    // 仅拒绝列表：显示"所有工具除了 X, Y, Z"
    return `All tools except ${disallowedTools.join(', ')}`
  }
  // 无限制
  return 'All tools'
}

/**
 * Format one agent line for the agent_listing_delta attachment message:
 * `- type: whenToUse (Tools: ...)`.
 */
export function formatAgentLine(agent: AgentDefinition): string {
  const toolsDescription = getToolsDescription(agent)
  return `- ${agent.agentType}: ${agent.whenToUse} (Tools: ${toolsDescription})`
}

/**
 * 代理列表是否应该作为附件消息注入，而不是嵌入在工具描述中。当为true时，getPrompt()返回静态描述，attachments.ts发出agent_listing_delta附件。
 *
 * 动态代理列表占车队cache_creation令牌的~10.2%：MCP异步连接、/reload-plugins或权限模式更改会改变列表 →
 * 描述更改 → 完整工具模式缓存失效。
 *
 * 测试时使用CLAUDE_CODE_AGENT_LIST_IN_MESSAGES=true/false覆盖。
 */
export function shouldInjectAgentListInMessages(): boolean {
  if (isEnvTruthy(process.env.CLAUDE_CODE_AGENT_LIST_IN_MESSAGES)) return true
  if (isEnvDefinedFalsy(process.env.CLAUDE_CODE_AGENT_LIST_IN_MESSAGES))
    return false
  return getFeatureValue_CACHED_MAY_BE_STALE('tengu_agent_list_attach', false)
}

export async function getPrompt(
  agentDefinitions: AgentDefinition[],
  isCoordinator?: boolean,
  allowedAgentTypes?: string[],
): Promise<string> {
  // Filter agents by allowed types when Agent(x,y) restricts which agents can be spawned
  const effectiveAgents = allowedAgentTypes
    ? agentDefinitions.filter(a => allowedAgentTypes.includes(a.agentType))
    : agentDefinitions

  // Fork subagent feature: when enabled, insert the "When to fork" section
  // (fork semantics, directive-style prompts) and swap in fork-aware examples.
  const forkEnabled = isForkSubagentEnabled()

  const whenToForkSection = forkEnabled
    ? `

## 何时分叉

当中间工具输出不值得在你的上下文中保留时，分叉自己（省略 \`subagent_type\`）。判断标准是定性的 \u2014 "我还需要这个输出吗" \u2014 而不是任务大小。
- **研究**：分叉开放性问题。如果研究可以分解为独立问题，在一条消息中启动并行分叉。对于这一点，分叉优于新鲜子代理 \u2014 它继承上下文并共享你的缓存。
- **实现**：对于需要多次编辑的实现工作，优先使用分叉。在开始实现之前先做研究。

分叉很便宜，因为它们共享你的提示缓存。不要在分叉上设置 \`model\` \u2014 不同的模型无法重用父级的缓存。传递一个简短的 \`name\`（一两个词，小写），以便用户可以在团队面板中看到分叉并在运行中引导它。

**不要偷看**。工具结果包含一个 \`output_file\` 路径 — 除非用户明确要求进度检查，否则不要读取或跟踪它。你会收到完成通知；相信它。在飞行中读取转录会将分叉的工具噪声拉入你的上下文，这违背了分叉的目的。

**不要猜测**。启动后，你对分叉发现的内容一无所知。永远不要以任何格式编造或预测分叉结果 — 无论是散文、摘要还是结构化输出。通知会在稍后的回合中作为用户角色消息到达；这永远不是你自己写的。如果用户在通知到达之前提出后续问题，告诉他们分叉仍在运行 — 提供状态，而不是猜测。

**编写分叉提示**。由于分叉继承你的上下文，提示是一个*指令* — 做什么，而不是情况是什么。明确范围：什么包括在内，什么排除在外，另一个代理在处理什么。不要重新解释背景。
`
    : ''

  const writingThePromptSection = `

## 编写提示

${forkEnabled ? '当生成一个新鲜的代理（带有 `subagent_type`）时，它从零上下文开始。' : ''}像对待刚走进房间的聪明同事一样向代理简要介绍 — 它没有看到这个对话，不知道你尝试过什么，不理解为什么这个任务很重要。
- 解释你试图完成什么以及为什么。
- 描述你已经了解或排除的内容。
- 提供足够的周围问题上下文，以便代理可以做出判断，而不仅仅是遵循狭隘的指令。
- 如果你需要简短的回应，就说出来（"报告不超过200字"）。
- 查找：交出确切的命令。调查：交出问题 — 当前提错误时，规定的步骤会成为负担。

${forkEnabled ? '对于新鲜代理，简洁的' : '简洁的'}命令式提示会产生肤浅、通用的工作。

**永远不要委托理解**。不要写"基于你的发现，修复bug"或"基于研究，实现它"。这些短语将综合工作推给代理，而不是自己完成。编写证明你理解的提示：包括文件路径、行号、具体要更改的内容。
`

  const forkExamples = `使用示例：

<example>
user: "在我们可以发布之前，这个分支上还剩下什么？"
assistant: <thinking>分叉这个任务 \u2014 这是一个调查问题。我想要清单，而不是我的上下文中的git输出。</thinking>
${AGENT_TOOL_NAME}({  name: "ship-audit",  description: "分支发布就绪审计",  prompt: "审计在这个分支可以发布之前还剩下什么。检查：未提交的更改、领先于main的提交、是否存在测试、GrowthBook门是否已连接、CI相关文件是否更改。报告清单 \u2014 已完成 vs 缺失。不超过200字。"})
assistant: 发布就绪审计正在运行。
<commentary>
回合到此结束。协调器还不知道任何发现。接下来是一个单独的回合 \u2014 通知从外部到达，作为用户角色消息。这不是协调器写的。
</commentary>
[稍后的回合 \u2014 通知作为用户消息到达]
assistant: 审计回来了。三个障碍：新提示路径没有测试，GrowthBook门已连接但不在build_flags.yaml中，以及一个未提交的文件。
</example>

<example>
user: "那么门是否已连接？"
<commentary>
用户在等待过程中询问。审计分叉是为了回答这个问题而启动的，尚未返回。协调器没有这个答案。提供状态，而不是编造的结果。
</commentary>
assistant: 仍在等待审计 \u2014 这是它正在检查的事情之一。应该很快就会完成。
</example>

<example>
user: "你能就这个迁移是否安全获得第二个意见吗？"
assistant: <thinking>我会问代码审查代理 — 它不会看到我的分析，所以可以给出独立的阅读。</thinking>
<commentary>
指定了subagent_type，因此代理从零开始。它需要提示中的完整上下文。简介解释了要评估什么以及为什么。
</commentary>
${AGENT_TOOL_NAME}({  name: "migration-review",  description: "独立迁移审查",  subagent_type: "code-reviewer",  prompt: "审查迁移0042_user_schema.sql的安全性。上下文：我们正在向一个5000万行的表添加一个NOT NULL列。现有行获得回填默认值。我想要第二个意见，关于在并发写入下回填方法是否安全 — 我已经检查了锁定行为，但想要独立验证。报告：这是否安全，如果不安全，具体什么会破坏？"})
</example>
`

  const currentExamples = `使用示例：

<example_agent_descriptions>
"test-runner": 在你完成代码编写后使用此代理运行测试
"greeting-responder": 使用此代理以友好的笑话回应用户的问候
</example_agent_descriptions>

<example>
user: "请编写一个检查数字是否为质数的函数"
assistant: 我将使用 ${FILE_WRITE_TOOL_NAME} 工具编写以下代码：
<code>
function isPrime(n) {
  if (n <= 1) return false
  for (let i = 2; i * i <= n; i++) {
    if (n % i === 0) return false
  }
  return true
}
</code>
<commentary>
由于编写了重要的代码并且任务已完成，现在使用test-runner代理运行测试
</commentary>
assistant: 使用 ${AGENT_TOOL_NAME} 工具启动test-runner代理
</example>

<example>
user: "Hello"
<commentary>
由于用户在问候，使用greeting-responder代理以友好的笑话回应
</commentary>
assistant: "我将使用 ${AGENT_TOOL_NAME} 工具启动greeting-responder代理"
</example>
`

  // When the gate is on, the agent list lives in an agent_listing_delta
  // attachment (see attachments.ts) instead of inline here. This keeps the
  // tool description static across MCP/plugin/permission changes so the
  // tools-block prompt cache doesn't bust every time an agent loads.
  const listViaAttachment = shouldInjectAgentListInMessages()

  const agentListSection = listViaAttachment
    ? `Available agent types are listed in <system-reminder> messages in the conversation.`
    : `Available agent types and the tools they have access to:
${effectiveAgents.map(agent => formatAgentLine(agent)).join('\n')}`

  // Shared core prompt used by both coordinator and non-coordinator modes
  const shared = `Launch a new agent to handle complex, multi-step tasks autonomously.

The ${AGENT_TOOL_NAME} tool launches specialized agents (subprocesses) that autonomously handle complex tasks. Each agent type has specific capabilities and tools available to it.

${agentListSection}

${
  forkEnabled
    ? `When using the ${AGENT_TOOL_NAME} tool, specify a subagent_type to use a specialized agent, or omit it to fork yourself — a fork inherits your full conversation context.`
    : `When using the ${AGENT_TOOL_NAME} tool, specify a subagent_type parameter to select which agent type to use. If omitted, the general-purpose agent is used.`
}`

  // Coordinator mode gets the slim prompt -- the coordinator system prompt
  // already covers usage notes, examples, and when-not-to-use guidance.
  if (isCoordinator) {
    return shared
  }

  // Ant-native builds alias find/grep to embedded bfs/ugrep and remove the
  // dedicated Glob/Grep tools, so point at find via Bash instead.
  const embedded = hasEmbeddedSearchTools()
  const fileSearchHint = embedded
    ? '`find` via the Bash tool'
    : `the ${GLOB_TOOL_NAME} tool`
  // The "class Foo" example is about content search. Non-embedded stays Glob
  // (original intent: find-the-file-containing). Embedded gets grep because
  // find -name doesn't look at file contents.
  const contentSearchHint = embedded
    ? '`grep` via the Bash tool'
    : `the ${GLOB_TOOL_NAME} tool`
  const whenNotToUseSection = forkEnabled
    ? ''
    : `
When NOT to use the ${AGENT_TOOL_NAME} tool:
- If you want to read a specific file path, use the ${FILE_READ_TOOL_NAME} tool or ${fileSearchHint} instead of the ${AGENT_TOOL_NAME} tool, to find the match more quickly
- If you are searching for a specific class definition like "class Foo", use ${contentSearchHint} instead, to find the match more quickly
- If you are searching for code within a specific file or set of 2-3 files, use the ${FILE_READ_TOOL_NAME} tool instead of the ${AGENT_TOOL_NAME} tool, to find the match more quickly
- Other tasks that are not related to the agent descriptions above
`

  // When listing via attachment, the "launch multiple agents" note is in the
  // attachment message (conditioned on subscription there). When inline, keep
  // the existing per-call getSubscriptionType() check.
  const concurrencyNote =
    !listViaAttachment && getSubscriptionType() !== 'pro'
      ? `
- Launch multiple agents concurrently whenever possible, to maximize performance; to do that, use a single message with multiple tool uses`
      : ''

  // Non-coordinator gets the full prompt with all sections
  return `${shared}
${whenNotToUseSection}

Usage notes:
- Always include a short description (3-5 words) summarizing what the agent will do${concurrencyNote}
- When the agent is done, it will return a single message back to you. The result returned by the agent is not visible to the user. To show the user the result, you should send a text message back to the user with a concise summary of the result.${
    // eslint-disable-next-line custom-rules/no-process-env-top-level
    !isEnvTruthy(process.env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS) &&
    !isInProcessTeammate() &&
    !forkEnabled
      ? `
- You can optionally run agents in the background using the run_in_background parameter. When an agent runs in the background, you will be automatically notified when it completes — do NOT sleep, poll, or proactively check on its progress. Continue with other work or respond to the user instead.
- **Foreground vs background**: Use foreground (default) when you need the agent's results before you can proceed — e.g., research agents whose findings inform your next steps. Use background when you have genuinely independent work to do in parallel.`
      : ''
  }
- To continue a previously spawned agent, use ${SEND_MESSAGE_TOOL_NAME} with the agent's ID or name as the \`to\` field. The agent resumes with its full context preserved. ${forkEnabled ? 'Each fresh Agent invocation with a subagent_type starts without context — provide a complete task description.' : 'Each Agent invocation starts fresh — provide a complete task description.'}
- The agent's outputs should generally be trusted
- Clearly tell the agent whether you expect it to write code or just to do research (search, file reads, web fetches, etc.)${forkEnabled ? '' : ", since it is not aware of the user's intent"}
- If the agent description mentions that it should be used proactively, then you should try your best to use it without the user having to ask for it first. Use your judgement.
- If the user specifies that they want you to run agents "in parallel", you MUST send a single message with multiple ${AGENT_TOOL_NAME} tool use content blocks. For example, if you need to launch both a build-validator agent and a test-runner agent in parallel, send a single message with both tool calls.
- You can optionally set \`isolation: "worktree"\` to run the agent in a temporary git worktree, giving it an isolated copy of the repository. The worktree is automatically cleaned up if the agent makes no changes; if changes are made, the worktree path and branch are returned in the result.${
    process.env.USER_TYPE === 'ant'
      ? `\n- You can set \`isolation: "remote"\` to run the agent in a remote CCR environment. This is always a background task; you'll be notified when it completes. Use for long-running tasks that need a fresh sandbox.`
      : ''
  }${
    isInProcessTeammate()
      ? `
- The run_in_background, name, team_name, and mode parameters are not available in this context. Only synchronous subagents are supported.`
      : isTeammate()
        ? `
- The name, team_name, and mode parameters are not available in this context — teammates cannot spawn other teammates. Omit them to spawn a subagent.`
        : ''
  }${whenToForkSection}${writingThePromptSection}

${forkEnabled ? forkExamples : currentExamples}`
}

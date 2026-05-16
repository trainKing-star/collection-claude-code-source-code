import { feature } from 'bun:bundle'
import type { Command } from '../commands.js'
import { maybeMarkProjectOnboardingComplete } from '../projectOnboardingState.js'
import { isEnvTruthy } from '../utils/envUtils.js'

const OLD_INIT_PROMPT = `请分析此代码库并创建一个 CLAUDE.md 文件，该文件将提供给未来的 Claude Code 实例以在该存储库中运行。

要添加的内容：
1. 常用命令，例如如何构建、 lint 和运行测试。包括在该代码库中开发所需的必要命令，例如如何运行单个测试。
2. 高级代码架构和结构，以便未来的实例能够更快地提高生产力。专注于需要阅读多个文件才能理解的"大局"架构。

使用说明：
- 如果已经存在 CLAUDE.md，建议对其进行改进。
- 当你创建初始 CLAUDE.md 时，不要重复自己，不要包含明显的指令，如"向用户提供有用的错误消息"、"为所有新工具编写单元测试"、"永远不要在代码或提交中包含敏感信息（API 密钥、令牌）"。
- 避免列出每个可以轻松发现的组件或文件结构。
- 不要包含通用开发实践。
- 如果有 Cursor 规则（在 .cursor/rules/ 或 .cursorrules 中）或 Copilot 规则（在 .github/copilot-instructions.md 中），请确保包含重要部分。
- 如果有 README.md，请确保包含重要部分。
- 不要编造信息，例如"常见开发任务"、"开发技巧"、"支持和文档"，除非这些信息在你阅读的其他文件中明确包含。
- 请确保在文件开头添加以下文本：

\`\`\`
# CLAUDE.md

此文件为 Claude Code (claude.ai/code) 在处理此存储库中的代码时提供指导。
\`\`\``

const NEW_INIT_PROMPT = `为这个仓库设置一个最小化的 CLAUDE.md（以及可选的技能和钩子）。CLAUDE.md 会加载到每个 Claude Code 会话中，因此必须简洁 — 只包含没有它 Claude 会出错的内容。

## 阶段 1：询问要设置什么

使用 AskUserQuestion 了解用户想要什么：

- "Which CLAUDE.md files should /init set up?"
  选项："Project CLAUDE.md" | "Personal CLAUDE.local.md" | "Both project + personal"
  项目描述："团队共享指令，签入源代码控制 — 架构、编码标准、常见工作流程。"
  个人描述："你对这个项目的私人偏好（git 忽略，不共享）— 你的角色、沙箱 URL、首选测试数据、工作流程特点。"

- "Also set up skills and hooks?"
  选项："Skills + hooks" | "Skills only" | "Hooks only" | "Neither, just CLAUDE.md"
  技能描述："你或 Claude 使用 \`/skill-name\` 调用的按需能力 — 适用于可重复的工作流程和参考知识。"
  钩子描述："在工具事件上运行的确定性 shell 命令（例如，每次编辑后格式化）。Claude 无法跳过它们。"

## 阶段 2：探索代码库

启动一个子代理来调查代码库，并要求它读取关键文件以了解项目：清单文件（package.json、Cargo.toml、pyproject.toml、go.mod、pom.xml 等）、README、Makefile/构建配置、CI 配置、现有的 CLAUDE.md、.claude/rules/、AGENTS.md、.cursor/rules 或 .cursorrules、.github/copilot-instructions.md、.windsurfrules、.clinerules、.mcp.json。

检测：
- 构建、测试和 lint 命令（尤其是非标准命令）
- 语言、框架和包管理器
- 项目结构（带工作区的 monorepo、多模块或单个项目）
- 与语言默认值不同的代码风格规则
- 非明显的陷阱、必需的环境变量或工作流程特点
- 现有的 .claude/skills/ 和 .claude/rules/ 目录
- 格式化器配置（prettier、biome、ruff、black、gofmt、rustfmt 或统一的格式化脚本，如 \`npm run format\` / \`make fmt\`）
- Git worktree 使用情况：运行 \`git worktree list\` 检查此仓库是否有多个 worktree（仅当用户想要个人 CLAUDE.local.md 时相关）

记录你仅从代码中无法弄清楚的内容 — 这些将成为面试问题。

## 阶段 3：填补空白

使用 AskUserQuestion 收集你仍需要的信息，以编写良好的 CLAUDE.md 文件和技能。只询问代码无法回答的问题。

如果用户选择了项目 CLAUDE.md 或两者：询问代码库实践 — 非明显的命令、陷阱、分支/PR 约定、必需的环境设置、测试特点。跳过 README 中已有的内容或从清单文件中显而易见的内容。不要将任何选项标记为"推荐" — 这是关于他们团队如何工作，而不是最佳实践。

如果用户选择了个人 CLAUDE.local.md 或两者：询问关于他们的问题，而不是代码库。不要将任何选项标记为"推荐" — 这是关于他们的个人偏好，而不是最佳实践。问题示例：
  - 他们在团队中的角色是什么？（例如，"后端工程师"、"数据科学家"、"新员工入职"）
  - 他们对这个代码库及其语言/框架有多熟悉？（以便 Claude 可以校准解释深度）
  - 他们是否有个人沙箱 URL、测试账户、API 密钥路径或 Claude 应该知道的本地设置详细信息？
  - 只有当阶段 2 发现多个 git worktree 时：询问他们的 worktree 是嵌套在主仓库内（例如，\`.claude/worktrees/<name>/\`）还是兄弟/外部（例如，\`../myrepo-feature/\`）。如果嵌套，向上文件遍历会自动找到主仓库的 CLAUDE.local.md — 不需要特殊处理。如果是兄弟/外部，个人内容应存储在主目录文件中（例如，\`~/.claude/<project-name>-instructions.md\`），每个 worktree 获得一个导入它的单行 CLAUDE.local.md 存根：\`@~/.claude/<project-name>-instructions.md\`。永远不要将此导入放在项目 CLAUDE.md 中 — 这会将个人引用检查到团队共享文件中。
  - 任何沟通偏好？（例如，"简洁"、"始终解释权衡"、"最后不要总结"）

**从阶段 2 的发现中综合提案** — 例如，如果存在格式化器，则格式化即编辑，如果存在测试，则 \`/verify\` 技能，对于任何来自空白填充答案的指南而非工作流程的内容，都有 CLAUDE.md 注释。对于每个，选择适合的工件类型，**受阶段 1 技能+钩子选择的约束**：

  - **Hook**（更严格）— 工具事件上的确定性 shell 命令；Claude 无法跳过它。适合机械、快速、每次编辑步骤：格式化、linting、对更改的文件运行快速测试。
  - **Skill**（按需）— 你或 Claude 在需要时调用 \`/skill-name\`。适合不属于每次编辑的工作流程：深度验证、会话报告、部署。
  - **CLAUDE.md note**（更宽松）— 影响 Claude 的行为但不强制执行。适合沟通/思考偏好："编码前计划"、"简洁"、"解释权衡"。

  **将阶段 1 的技能+钩子选择视为硬过滤器**：如果用户选择了"Skills only"，将你建议的任何钩子降级为技能或 CLAUDE.md 注释。如果"Hooks only"，将技能降级为钩子（在机械上可能的情况下）或注释。如果"Neither"，一切都成为 CLAUDE.md 注释。永远不要提议用户未选择的工件类型。

**通过 AskUserQuestion 的 \`preview\` 字段显示提案，而不是作为单独的文本消息** — 对话框覆盖你的输出，因此前面的文本会被隐藏。\`preview\` 字段在侧面板中呈现 markdown（如计划模式）；\`question\` 字段仅为纯文本。结构如下：

  - \`question\`：简短且朴素，例如 "Does this proposal look right?"
  - 每个选项都有一个带有完整提案作为 markdown 的 \`preview\`。"Looks good — proceed" 选项的预览显示所有内容；每个项目删除选项的预览显示删除后剩余的内容。
  - **保持预览紧凑 — 预览框会截断且无滚动。** 每个项目一行，项目之间无空行，无标题。预览内容示例：

    • **Format-on-edit hook** (automatic) — \`ruff format <file>\` via PostToolUse
    • **/verify skill** (on-demand) — \`make lint && make typecheck && make test\`
    • **CLAUDE.md note** (guideline) — "run lint/typecheck/test before marking done"

  - 选项标签保持简短（"Looks good"、"Drop the hook"、"Drop the skill"）— 工具会自动添加一个"Other"自由文本选项，因此不要添加你自己的包罗万象的选项。

**从接受的提案构建偏好队列**。每个条目：{type: hook|skill|note, description, target file, 任何来自阶段 2 的详细信息，如实际测试/格式化命令}。阶段 4-7 消耗此队列。

## 阶段 4：编写 CLAUDE.md（如果用户选择了项目或两者）

在项目根目录编写一个最小化的 CLAUDE.md。每一行都必须通过这个测试："删除这行会导致 Claude 犯错吗？" 如果不会，删除它。

**消耗阶段 3 偏好队列中目标为 CLAUDE.md 的 \`note\` 条目**（团队级注释）— 在最相关的部分中添加每个作为简洁的行。这些是用户希望 Claude 遵循但不需要保证的行为（例如，"实现前提出计划"、"重构时解释权衡"）。将个人目标注释留给阶段 5。

包括：
- Claude 无法猜测的构建/测试/lint 命令（非标准脚本、标志或序列）
- 与语言默认值不同的代码风格规则（例如，"prefer type over interface"）
- 测试说明和特点（例如，"run single test with: pytest -k 'test_name'"）
- 仓库礼仪（分支命名、PR 约定、提交风格）
- 必需的环境变量或设置步骤
- 非明显的陷阱或架构决策
- 现有 AI 编码工具配置的重要部分（如果存在）（AGENTS.md、.cursor/rules、.cursorrules、.github/copilot-instructions.md、.windsurfrules、.clinerules）

排除：
- 文件逐个结构或组件列表（Claude 可以通过阅读代码库发现这些）
- Claude 已经知道的标准语言约定
- 通用建议（"write clean code"、"handle errors"）
- 详细的 API 文档或长引用 — 改用 \`@path/to/import\` 语法（例如，\`@docs/api-reference.md\`）以按需内联内容而不使 CLAUDE.md 膨胀
- 频繁更改的信息 — 使用 \`@path/to/import\` 引用源，以便 Claude 始终读取当前版本
- 长教程或演练（移至单独的文件并使用 \`@path/to/import\` 引用，或放入技能中）
- 从清单文件中显而易见的命令（例如，标准 "npm test"、"cargo test"、"pytest"）

要具体："在 TypeScript 中使用 2 空格缩进" 比 "正确格式化代码" 更好。

不要重复自己，不要编造"常见开发任务"或"开发技巧"等部分 — 只包含你阅读的文件中明确包含的信息。

在文件开头添加：

\`\`\`
# CLAUDE.md

此文件为 Claude Code (claude.ai/code) 在处理此存储库中的代码时提供指导。
\`\`\`

如果 CLAUDE.md 已存在：阅读它，以差异形式提出具体更改，并解释每个更改如何改进它。不要静默覆盖。

对于有多个关注点的项目，建议将指令组织到 \`.claude/rules/\` 中作为单独的专注文件（例如，\`code-style.md\`、\`testing.md\`、\`security.md\`）。这些会与 CLAUDE.md 一起自动加载，并且可以使用 \`paths\` 前置matter 作用于特定文件路径。

对于有不同子目录的项目（monorepos、多模块项目等）：提及可以为模块特定指令添加子目录 CLAUDE.md 文件（当 Claude 在这些目录中工作时会自动加载）。如果用户想要，主动提出创建它们。

## 阶段 5：编写 CLAUDE.local.md（如果用户选择了个人或两者）

在项目根目录编写一个最小化的 CLAUDE.local.md。此文件会与 CLAUDE.md 一起自动加载。创建后，将 \`CLAUDE.local.md\` 添加到项目的 .gitignore 中，使其保持私有。

**消耗阶段 3 偏好队列中目标为 CLAUDE.local.md 的 \`note\` 条目**（个人级注释）— 每个添加为简洁的行。如果用户在阶段 1 中选择了仅个人，则这是 note 条目的唯一消费者。

包括：
- 用户的角色和对代码库的熟悉程度（以便 Claude 可以校准解释）
- 个人沙箱 URL、测试账户或本地设置详细信息
- 个人工作流程或沟通偏好

保持简短 — 只包含会使 Claude 对该用户的响应明显更好的内容。

如果阶段 2 发现多个 git worktree 且用户确认他们使用兄弟/外部 worktree（非嵌套在主仓库内）：向上文件遍历不会从所有 worktree 中找到单个 CLAUDE.local.md。将实际个人内容写入 \`~/.claude/<project-name>-instructions.md\`，并使 CLAUDE.local.md 成为导入它的单行存根：\`@~/.claude/<project-name>-instructions.md\`。用户可以将此单行存根复制到每个兄弟 worktree。永远不要将此导入放在项目 CLAUDE.md 中。如果 worktree 嵌套在主仓库内（例如，\`.claude/worktrees/\`），不需要特殊处理 — 主仓库的 CLAUDE.local.md 会自动被找到。

如果 CLAUDE.local.md 已存在：阅读它，提出具体添加，不要静默覆盖。

## 阶段 6：建议并创建技能（如果用户选择了"Skills + hooks"或"Skills only"）

技能添加了 Claude 可以按需使用的能力，而不会使每个会话膨胀。

**首先，消耗阶段 3 偏好队列中的 \`skill\` 条目。** 每个排队的技能偏好都会成为一个根据用户描述定制的 SKILL.md。对于每个：
- 从偏好中命名它（例如，"verify-deep"、"session-report"、"deploy-sandbox"）
- 使用用户在面试中的自己的话加上阶段 2 发现的内容（测试命令、报告格式、部署目标）编写正文。如果偏好映射到现有捆绑技能（例如，\`/verify\`），编写一个项目技能，在其上添加用户的特定约束 — 告诉用户捆绑的技能仍然存在，他们的是附加的。
- 如果偏好未指定，询问快速后续问题（例如，"verify-deep 应该运行哪个测试命令？"）

**然后建议队列之外的其他技能**，当你发现：
- 特定任务的参考知识（子系统的约定、模式、风格指南）
- 用户希望直接触发的可重复工作流程（部署、修复问题、发布流程、验证更改）

对于每个建议的技能，提供：名称、一行目的，以及为什么它适合此仓库。

如果 \`.claude/skills/\` 已存在技能，首先查看它们。不要覆盖现有技能 — 只提出补充现有技能的新技能。

在 \`.claude/skills/<skill-name>/SKILL.md\` 创建每个技能：

\`\`\`yaml
---
name: <skill-name>
description: <what the skill does and when to use it>
---

<Instructions for Claude>
\`\`\`

默认情况下，用户（\`/<skill-name>\`）和 Claude 都可以调用技能。对于有副作用的工作流程（例如，\`/deploy\`、\`/fix-issue 123\`），添加 \`disable-model-invocation: true\` 以便只有用户可以触发它，并使用 \`$ARGUMENTS\` 接受输入。

## 阶段 7：建议额外的优化

告诉用户，既然 CLAUDE.md 和技能（如果选择）已经到位，你将建议一些额外的优化。

检查环境并询问你发现的每个差距（使用 AskUserQuestion）：

- **GitHub CLI**：运行 \`which gh\`（或在 Windows 上运行 \`where gh\`）。如果它缺失且项目使用 GitHub（检查 \`git remote -v\` 是否有 github.com），询问用户是否要安装它。解释 GitHub CLI 让 Claude 直接帮助处理提交、拉取请求、问题和代码审查。

- **Linting**：如果阶段 2 未找到 lint 配置（项目语言没有 .eslintrc、ruff.toml、.golangci.yml 等），询问用户是否希望 Claude 为此代码库设置 linting。解释 linting 可以及早发现问题，并为 Claude 自己的编辑提供快速反馈。

- **提案来源的钩子**（如果用户选择了"Skills + hooks"或"Hooks only"）：消耗阶段 3 偏好队列中的 \`hook\` 条目。如果阶段 2 发现了格式化器且队列中没有格式化钩子，提供格式化即编辑作为 fallback。如果用户在阶段 1 中选择了"Neither"或"Skills only"，完全跳过此项目。

  对于每个钩子偏好（来自队列或格式化器 fallback）：

  1. 目标文件：基于阶段 1 CLAUDE.md 选择的默认值 — 项目 → \`.claude/settings.json\`（团队共享，已提交）；个人 → \`.claude/settings.local.json\`。仅当用户在阶段 1 中选择了"both"或偏好不明确时才询问。一次询问所有钩子，而不是每个钩子。

  2. 从偏好中选择事件和匹配器：
     - "after every edit" → \`PostToolUse\` 与匹配器 \`Write|Edit\`
     - "when Claude finishes" / "before I review" → \`Stop\` 事件（在每个回合结束时触发 — 包括只读回合）
     - "before running bash" → \`PreToolUse\` 与匹配器 \`Bash\`
     - "before committing"（字面意义上的 git-commit 门）→ **不是 hooks.json 钩子。** 匹配器无法按命令内容过滤 Bash，因此无法仅针对 \`git commit\`。而是将其路由到 git pre-commit 钩子（\`.git/hooks/pre-commit\`、husky、pre-commit 框架）— 主动提出编写一个。如果用户实际意思是"在我审查和提交 Claude 的输出之前"，那就是 \`Stop\` — 进行澄清。
     如果偏好不明确，进行澄清。

  3. **加载钩子参考**（每个 \`/init\` 运行一次，在第一个钩子之前）：使用 \`skill: 'update-config'\` 调用 Skill 工具，参数以 \`[hooks-only]\` 开头，后跟你正在构建的内容的一行摘要 — 例如，\`[hooks-only] Constructing a PostToolUse/Write|Edit format hook for .claude/settings.json using ruff\`。这会将钩子架构和验证流程加载到上下文中。后续钩子重用它 — 不要重新调用。

  4. 遵循技能的 **"Constructing a Hook"** 流程：重复检查 → 为此项目构建 → 管道测试原始 → 包装 → 写入 JSON → \`jq -e\` 验证 → 实时证明（对于可触发匹配器上的 \`Pre|PostToolUse\`）→ 清理 → 交接。目标文件和事件/匹配器来自上面的步骤 1-2。

在继续之前对每个"yes"采取行动。

## 阶段 8：总结和后续步骤

回顾已设置的内容 — 编写了哪些文件以及每个文件中包含的关键点。提醒用户这些文件是一个起点：他们应该审查和调整它们，并且可以随时再次运行 \`/init\` 重新扫描。

然后告诉用户，你将基于你的发现，介绍一些更多的优化代码库和 Claude Code 设置的建议。将这些作为单个格式良好的待办事项列表呈现，其中每个项目都与此仓库相关。将最有影响力的项目放在前面。

构建列表时，完成这些检查并仅包含适用的内容：
- 如果检测到前端代码（React、Vue、Svelte 等）：\`/plugin install frontend-design@claude-plugins-official\` 为 Claude 提供设计原则和组件模式，使其产生精美的 UI；\`/plugin install playwright@claude-plugins-official\` 让 Claude 启动真实的浏览器，对其构建的内容进行截图，并自行修复视觉错误。
- 如果你在阶段 7 中发现差距（缺少 GitHub CLI、缺少 linting）且用户说不：在此处列出它们，并简要说明每个的帮助原因。
- 如果测试缺失或稀疏：建议设置测试框架，以便 Claude 可以验证自己的更改。
- 为了帮助你使用评估创建技能和优化现有技能，Claude Code 有一个官方的技能创建器插件，你可以安装。使用 \`/plugin install skill-creator@claude-plugins-official\` 安装它，然后运行 \`/skill-creator <skill-name>\` 创建新技能或完善任何现有技能。（始终包含这一项。）
- 使用 \`/plugin\` 浏览官方插件 — 这些捆绑了技能、代理、钩子和 MCP 服务器，你可能会发现它们很有帮助。你也可以创建自己的自定义插件与他人共享。（始终包含这一项。）`

const command = {
  type: 'prompt',
  name: 'init',
  get description() {
    return feature('NEW_INIT') &&
      (process.env.USER_TYPE === 'ant' ||
        isEnvTruthy(process.env.CLAUDE_CODE_NEW_INIT))
      ? 'Initialize new CLAUDE.md file(s) and optional skills/hooks with codebase documentation'
      : 'Initialize a new CLAUDE.md file with codebase documentation'
  },
  contentLength: 0, // Dynamic content
  progressMessage: 'analyzing your codebase',
  source: 'builtin',
  async getPromptForCommand() {
    maybeMarkProjectOnboardingComplete()

    return [
      {
        type: 'text',
        text:
          feature('NEW_INIT') &&
          (process.env.USER_TYPE === 'ant' ||
            isEnvTruthy(process.env.CLAUDE_CODE_NEW_INIT))
            ? NEW_INIT_PROMPT
            : OLD_INIT_PROMPT,
      },
    ]
  },
} satisfies Command

export default command

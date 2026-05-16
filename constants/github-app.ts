export const PR_TITLE = 'Add Claude Code GitHub Workflow'

export const GITHUB_ACTION_SETUP_DOCS_URL =
  'https://github.com/anthropics/claude-code-action/blob/main/docs/setup.md'

export const WORKFLOW_CONTENT = `name: Claude Code

on:
  issue_comment:
    types: [created]
  pull_request_review_comment:
    types: [created]
  issues:
    types: [opened, assigned]
  pull_request_review:
    types: [submitted]

jobs:
  claude:
    if: |
      (github.event_name == 'issue_comment' && contains(github.event.comment.body, '@claude')) ||
      (github.event_name == 'pull_request_review_comment' && contains(github.event.comment.body, '@claude')) ||
      (github.event_name == 'pull_request_review' && contains(github.event.review.body, '@claude')) ||
      (github.event_name == 'issues' && (contains(github.event.issue.body, '@claude') || contains(github.event.issue.title, '@claude')))
    runs-on: ubuntu-latest
    permissions:
      contents: read
      pull-requests: read
      issues: read
      id-token: write
      actions: read # 允许 Claude 读取 PR 上的 CI 结果
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
        with:
          fetch-depth: 1

      - name: Run Claude Code
        id: claude
        uses: anthropics/claude-code-action@v1
        with:
          anthropic_api_key: \${{ secrets.ANTHROPIC_API_KEY }}

          # 这是一个可选设置，允许 Claude 读取 PR 上的 CI 结果
          additional_permissions: |
            actions: read

          # 可选：给 Claude 一个自定义提示。如果未指定，Claude 将执行标记它的评论中指定的指令。
          # prompt: 'Update the pull request description to include a summary of changes.'

          # 可选：添加 claude_args 来自定义行为和配置
          # 请参阅 https://github.com/anthropics/claude-code-action/blob/main/docs/usage.md
          # 或 https://code.claude.com/docs/en/cli-reference 了解可用选项
          # claude_args: '--allowed-tools Bash(gh pr:*)'

`

export const PR_BODY = `## 🤖 安装 Claude Code GitHub 应用

此 PR 添加了一个 GitHub Actions 工作流，在我们的仓库中启用 Claude Code 集成。

### 什么是 Claude Code？

[Claude Code](https://claude.com/claude-code) 是一个 AI 编码助手，可以帮助：
- 修复错误和改进代码  
- 更新文档
- 实现新功能
- 代码审查和建议
- 编写测试
- 以及更多！

### 工作原理

一旦此 PR 合并，我们将能够通过在拉取请求或 issue 评论中提及 @claude 来与 Claude 交互。
工作流触发后，Claude 将分析评论和周围上下文，并在 GitHub action 中执行请求。

### 重要说明

- **此工作流在 PR 合并后才会生效**
- **@claude 提及在合并完成后才会生效**
- 每当在 PR 或 issue 评论中提及 Claude 时，工作流会自动运行
- Claude 可以访问整个 PR 或 issue 上下文，包括文件、差异和之前的评论

### 安全性

- 我们的 Anthropic API 密钥安全存储为 GitHub Actions 密钥
- 只有对仓库有写入权限的用户才能触发工作流
- 所有 Claude 运行都存储在 GitHub Actions 运行历史中
- Claude 的默认工具仅限于读取/写入文件以及通过创建评论、分支和提交与我们的仓库交互
- 我们可以通过在工作流文件中添加以下内容来添加更多允许的工具：

\`\`\`
allowed_tools: Bash(npm install),Bash(npm run build),Bash(npm run lint),Bash(npm run test)
\`\`\`

[Claude Code action 仓库](https://github.com/anthropics/claude-code-action) 中有更多信息。

合并此 PR 后，让我们尝试在任何 PR 的评论中提及 @claude 开始使用！`

export const CODE_REVIEW_PLUGIN_WORKFLOW_CONTENT = `name: Claude Code Review

on:
  pull_request:
    types: [opened, synchronize, ready_for_review, reopened]
    # 可选：仅在特定文件变更时运行
    # paths:
    #   - "src/**/*.ts"
    #   - "src/**/*.tsx"
    #   - "src/**/*.js"
    #   - "src/**/*.jsx"

jobs:
  claude-review:
    # 可选：按 PR 作者过滤
    # if: |
    #   github.event.pull_request.user.login == 'external-contributor' ||
    #   github.event.pull_request.user.login == 'new-developer' ||
    #   github.event.pull_request.author_association == 'FIRST_TIME_CONTRIBUTOR'

    runs-on: ubuntu-latest
    permissions:
      contents: read
      pull-requests: read
      issues: read
      id-token: write

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
        with:
          fetch-depth: 1

      - name: Run Claude Code Review
        id: claude-review
        uses: anthropics/claude-code-action@v1
        with:
          anthropic_api_key: \${{ secrets.ANTHROPIC_API_KEY }}
          plugin_marketplaces: 'https://github.com/anthropics/claude-code.git'
          plugins: 'code-review@claude-code-plugins'
          prompt: '/code-review:code-review \${{ github.repository }}/pull/\${{ github.event.pull_request.number }}'
          # 请参阅 https://github.com/anthropics/claude-code-action/blob/main/docs/usage.md
          # 或 https://code.claude.com/docs/en/cli-reference 了解可用选项

`

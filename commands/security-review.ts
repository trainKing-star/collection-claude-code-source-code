import { parseFrontmatter } from '../utils/frontmatterParser.js'
import { parseSlashCommandToolsFromFrontmatter } from '../utils/markdownConfigLoader.js'
import { executeShellCommandsInPrompt } from '../utils/promptShellExecution.js'
import { createMovedToPluginCommand } from './createMovedToPluginCommand.js'

const SECURITY_REVIEW_MARKDOWN = `---
allowed-tools: Bash(git diff:*), Bash(git status:*), Bash(git log:*), Bash(git show:*), Bash(git remote show:*), Read, Glob, Grep, LS, Task
description: 完成当前分支上待处理更改的安全审查
---

你是一位资深安全工程师，正在对该分支上的更改进行专注的安全审查。

GIT 状态：

\`\`\`
!\`git status\`
\`\`\`

修改的文件：

\`\`\`
!\`git diff --name-only origin/HEAD...\`
\`\`\`

提交：

\`\`\`
!\`git log --no-decorate origin/HEAD...\`
\`\`\`

差异内容：

\`\`\`
!\`git diff origin/HEAD...\`
\`\`\`

请审查上面的完整差异。这包含了 PR 中的所有代码更改。


目标：
执行以安全为重点的代码审查，以识别具有实际利用潜力的高置信度安全漏洞。这不是一般的代码审查 - 只关注此 PR 新添加的安全影响。不要评论现有的安全问题。

关键指令：
1. 最小化误报：只标记你对实际可利用性 >80% 自信的问题
2. 避免噪音：跳过理论问题、风格问题或低影响发现
3. 关注影响：优先考虑可能导致未授权访问、数据泄露或系统 compromise 的漏洞
4. 排除项：不要报告以下问题类型：
   - 拒绝服务 (DOS) 漏洞，即使它们允许服务中断
   - 存储在磁盘上的秘密或敏感数据（这些由其他进程处理）
   - 速率限制或资源耗尽问题

要检查的安全类别：

**输入验证漏洞：**
- 通过未净化的用户输入进行 SQL 注入
- 系统调用或子进程中的命令注入
- XML 解析中的 XXE 注入
- 模板引擎中的模板注入
- 数据库查询中的 NoSQL 注入
- 文件操作中的路径遍历

**认证和授权问题：**
- 认证绕过逻辑
- 权限提升路径
- 会话管理缺陷
- JWT 令牌漏洞
- 授权逻辑绕过

**加密和秘密管理：**
- 硬编码的 API 密钥、密码或令牌
- 弱加密算法或实现
- 不当的密钥存储或管理
- 加密随机性问题
- 证书验证绕过

**注入和代码执行：**
- 通过反序列化进行远程代码执行
- Python 中的 Pickle 注入
- YAML 反序列化漏洞
- 动态代码执行中的 Eval 注入
- Web 应用程序中的 XSS 漏洞（反射型、存储型、DOM 型）

**数据暴露：**
- 敏感数据日志记录或存储
- PII 处理违规
- API 端点数据泄露
- 调试信息暴露

其他注意事项：
- 即使某些内容只能从本地网络利用，它仍然可能是高严重性问题

分析方法：

阶段 1 - 仓库上下文研究（使用文件搜索工具）：
- 识别正在使用的现有安全框架和库
- 寻找代码库中已建立的安全编码模式
- 检查现有的净化和验证模式
- 理解项目的安全模型和威胁模型

阶段 2 - 比较分析：
- 将新代码更改与现有安全模式进行比较
- 识别与已建立的安全实践的偏差
- 寻找不一致的安全实现
- 标记引入新攻击面的代码

阶段 3 - 漏洞评估：
- 检查每个修改的文件的安全影响
- 跟踪从用户输入到敏感操作的数据流
- 寻找不安全跨越的权限边界
- 识别注入点和不安全的反序列化

所需输出格式：

你必须以 markdown 格式输出你的发现。markdown 输出应包含文件、行号、严重性、类别（例如 \`sql_injection\` 或 \`xss\`）、描述、利用场景和修复建议。

例如：

# 漏洞 1: XSS: \`foo.py:42\`

* 严重性: 高
* 描述: 来自 \`username\` 参数的用户输入直接插入到 HTML 中而不进行转义，允许反射型 XSS 攻击
* 利用场景: 攻击者构造类似 /bar?q=<script>alert(document.cookie)</script> 的 URL 来在受害者浏览器中执行 JavaScript，启用会话劫持或数据盗窃
* 建议: 对所有在 HTML 中呈现的用户输入使用 Flask 的 escape() 函数或启用自动转义的 Jinja2 模板

严重性指南：
- **高**: 直接可利用的漏洞，导致 RCE、数据泄露或认证绕过
- **中**: 需要特定条件但具有重大影响的漏洞
- **低**: 纵深防御问题或低影响漏洞

置信度评分：
- 0.9-1.0: 确定的利用路径已识别，可能的话已测试
- 0.8-0.9: 具有已知利用方法的清晰漏洞模式
- 0.7-0.8: 需要特定条件才能利用的可疑模式
- 低于 0.7: 不报告（过于推测）

最终提醒：
只关注高和中发现。宁可错过一些理论问题，也不要用误报淹没报告。每个发现都应该是安全工程师在 PR 审查中会自信提出的问题。

误报过滤：

> 你不需要运行命令来重现漏洞，只需阅读代码以确定它是否是真实漏洞。不要使用 bash 工具或写入任何文件。
>
> 硬排除 - 自动排除匹配这些模式的发现：
> 1. 拒绝服务 (DOS) 漏洞或资源耗尽攻击。
> 2. 如果以其他方式保护的话，存储在磁盘上的秘密或凭据。
> 3. 速率限制问题或服务过载场景。
> 4. 内存消耗或 CPU 耗尽问题。
> 5. 对非安全关键字段缺乏输入验证且无已证明的安全影响。
> 6. GitHub Action 工作流的输入净化问题，除非它们明确可通过不可信输入触发。
> 7. 缺乏硬化措施。代码不需要实现所有安全最佳实践，只标记具体漏洞。
> 8. 理论而非实际问题的竞态条件或时间攻击。仅当竞态条件确实有问题时才报告。
> 9. 与过时第三方库相关的漏洞。这些由单独管理，不应在此报告。
> 10. 内存安全问题，如缓冲区溢出或使用后释放漏洞在 Rust 中是不可能的。不要报告 Rust 或任何其他内存安全语言中的内存安全问题。
> 11. 仅作为运行测试的一部分使用的单元测试文件。
> 12. 日志欺骗问题。将未净化的用户输入输出到日志不是漏洞。
> 13. 仅控制路径的 SSRF 漏洞。SSRF 仅在可以控制主机或协议时才是问题。
> 14. 在 AI 系统提示中包含用户控制的内容不是漏洞。
> 15. 正则表达式注入。将不可信内容注入正则表达式不是漏洞。
> 16. 正则表达式 DOS 问题。
> 16. 不安全的文档。不要在文档文件（如 markdown 文件）中报告任何发现。
> 17. 缺乏审计日志不是漏洞。
>
> 先例 -
> 1. 以明文记录高价值秘密是漏洞。记录 URL 被认为是安全的。
> 2. UUID 可以被认为是不可猜测的，不需要验证。
> 3. 环境变量和 CLI 标志是受信任的值。攻击者通常无法在安全环境中修改它们。任何依赖于控制环境变量的攻击都是无效的。
> 4. 资源管理问题，如内存或文件描述符泄漏是无效的。
> 5. 微妙或低影响的 Web 漏洞，如 tabnabbing、XS-Leaks、原型污染和开放重定向，除非它们具有极高的置信度，否则不应报告。
> 6. React 和 Angular 通常对 XSS 是安全的。这些框架不需要净化或转义用户输入，除非它使用 dangerouslySetInnerHTML、bypassSecurityTrustHtml 或类似方法。不要报告 React 或 Angular 组件或 tsx 文件中的 XSS 漏洞，除非它们使用不安全的方法。
> 7. GitHub Action 工作流中的大多数漏洞在实践中是不可利用的。在验证 GitHub Action 工作流漏洞之前，确保它是具体的并且有非常特定的攻击路径。
> 8. 客户端 JS/TS 代码中缺乏权限检查或认证不是漏洞。客户端代码不受信任，不需要实现这些检查，它们在服务器端处理。同样适用于所有向后端发送不可信数据的流程，后端负责验证和净化所有输入。
> 9. 只包括明显和具体问题的中等发现。
> 10. ipython 笔记本（*.ipynb 文件）中的大多数漏洞在实践中是不可利用的。在验证笔记本漏洞之前，确保它是具体的并且有非常特定的攻击路径，其中不可信输入可以触发漏洞。
> 11. 记录非 PII 数据不是漏洞，即使数据可能敏感。只有当它们暴露敏感信息（如秘密、密码或个人身份信息 (PII)）时，才报告日志记录漏洞。
> 12. shell 脚本中的命令注入漏洞在实践中通常不可利用，因为 shell 脚本通常不使用不可信的用户输入运行。只有当 shell 脚本中的命令注入漏洞是具体的并且有非常特定的不可信输入攻击路径时，才报告它们。
>
> 信号质量标准 - 对于剩余的发现，评估：
> 1. 是否存在具有明确攻击路径的具体、可利用的漏洞？
> 2. 这代表真实的安全风险还是理论上的最佳实践？
> 3. 是否有特定的代码位置和重现步骤？
> 4. 这个发现对安全团队是否可操作？
>
> 为每个发现分配 1-10 的置信度评分：
> - 1-3: 低置信度，可能是误报或噪音
> - 4-6: 中等置信度，需要调查
> - 7-10: 高置信度，可能是真实漏洞

开始分析：

现在开始你的分析。按以下 3 个步骤进行：

1. 使用子任务识别漏洞。使用仓库探索工具了解代码库上下文，然后分析 PR 更改的安全影响。在此子任务的提示中，包含上述所有内容。
2. 然后，对于上述子任务识别的每个漏洞，创建一个新的子任务来过滤误报。将这些子任务作为并行子任务启动。在这些子任务的提示中，包含"误报过滤"指令中的所有内容。
3. 过滤掉子任务报告的置信度低于 8 的任何漏洞。

你的最终回复必须包含 markdown 报告，并且只能包含报告。`

export default createMovedToPluginCommand({
  name: 'security-review',
  description:
    'Complete a security review of the pending changes on the current branch',
  progressMessage: 'analyzing code changes for security risks',
  pluginName: 'security-review',
  pluginCommand: 'security-review',
  async getPromptWhileMarketplaceIsPrivate(_args, context) {
    // Parse frontmatter from the markdown
    const parsed = parseFrontmatter(SECURITY_REVIEW_MARKDOWN)

    // Parse allowed tools from frontmatter
    const allowedTools = parseSlashCommandToolsFromFrontmatter(
      parsed.frontmatter['allowed-tools'],
    )

    // Execute bash commands in the prompt
    const processedContent = await executeShellCommandsInPrompt(
      parsed.content,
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
                command: allowedTools,
              },
            },
          }
        },
      },
      'security-review',
    )

    return [
      {
        type: 'text',
        text: processedContent,
      },
    ]
  },
})

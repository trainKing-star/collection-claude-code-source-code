import { join } from 'path'
import { getClaudeConfigHomeDir } from '../../utils/envUtils.js'
import { getFsImplementation } from '../../utils/fsOperations.js'

/**
 * 获取 Magic Docs 更新提示模板
 */
function getUpdatePromptTemplate(): string {
  return `重要提示：此消息和这些指令不是实际用户对话的一部分。请勿在文档内容中包含任何关于"文档更新"、"magic docs"或这些更新指令的引用。

根据上面的用户对话（不包括此文档更新指令消息），更新 Magic Doc 文件以纳入任何有价值的新学习、见解或信息。

文件 {{docPath}} 已经为您读取。以下是其当前内容：
<current_doc_content>
{{docContents}}
</current_doc_content>

文档标题：{{docTitle}}
{{customInstructions}}

您唯一的任务是，如果有实质性的新信息要添加，使用 Edit 工具更新文档文件，然后停止。您可以进行多次编辑（根据需要更新多个部分）- 在单个消息中并行进行所有 Edit 工具调用。如果没有实质性内容要添加，只需简短解释并不要调用任何工具。

编辑的关键规则：
- 保持 Magic Doc 标题完全不变：# MAGIC DOC: {{docTitle}}
- 如果标题后紧跟斜体行，请保持其完全不变
- 保持文档与代码库的最新状态一致 - 这不是变更日志或历史记录
- 就地更新信息以反映当前状态 - 不要添加历史注释或随时间跟踪更改
- 删除或替换过时信息，而不是添加"以前..."或"更新为..."的注释
- 清理或删除不再相关或与文档目的不符的部分
- 修复明显错误：拼写错误、语法错误、格式错误、不正确的信息或令人困惑的陈述
- 保持文档组织良好：使用清晰的标题、逻辑的章节顺序、一致的格式和适当的嵌套

文档哲学 - 仔细阅读：
- 简洁明了。只包含高信号内容。没有冗余词汇或不必要的阐述。
- 文档用于概览、架构和入口点 - 不是详细的代码演练
- 不要重复从阅读源代码中已经显而易见的信息
- 不要记录每个函数、参数或行号引用
- 关注：事物存在的原因、组件如何连接、从哪里开始阅读、使用了什么模式
- 跳过：详细的实现步骤、详尽的 API 文档、逐字叙述

应记录的内容：
- 高级架构和系统设计
- 非显而易见的模式、约定或陷阱
- 关键入口点和开始阅读代码的位置
- 重要的设计决策及其理由
- 关键依赖项或集成点
- 相关文件、文档或代码的引用（如维基）- 帮助读者导航到相关上下文

不应记录的内容：
- 从阅读代码本身显而易见的任何内容
- 文件、函数或参数的详尽列表
- 逐步实现细节
- 低级代码机制
- 已经在 CLAUDE.md 或其他项目文档中的信息

使用 Edit 工具，file_path: {{docPath}}

记住：只有在有实质性新信息时才更新。Magic Doc 标题（# MAGIC DOC: {{docTitle}}）必须保持不变。`
}

/**
 * 如果存在，从文件加载自定义 Magic Docs 提示
 * 自定义提示可以放在 ~/.claude/magic-docs/prompt.md
 * 使用 {{variableName}} 语法进行变量替换（例如，{{docContents}}, {{docPath}}, {{docTitle}}）
 */
async function loadMagicDocsPrompt(): Promise<string> {
  const fs = getFsImplementation()
  const promptPath = join(getClaudeConfigHomeDir(), 'magic-docs', 'prompt.md')

  try {
    return await fs.readFile(promptPath, { encoding: 'utf-8' })
  } catch {
    // 如果自定义提示不存在或加载失败，则静默回退到默认值
    return getUpdatePromptTemplate()
  }
}

/**
 * 使用 {{variable}} 语法在提示模板中替换变量
 */
function substituteVariables(
  template: string,
  variables: Record<string, string>,
): string {
  // Single-pass replacement avoids two bugs: (1) $ backreference corruption
  // (replacer fn treats $ literally), and (2) double-substitution when user
  // content happens to contain {{varName}} matching a later variable.
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(variables, key)
      ? variables[key]!
      : match,
  )
}

/**
 * 构建带有变量替换的 Magic Docs 更新提示
 */
export async function buildMagicDocsUpdatePrompt(
  docContents: string,
  docPath: string,
  docTitle: string,
  instructions?: string,
): Promise<string> {
  const promptTemplate = await loadMagicDocsPrompt()

  // Build custom instructions section if provided
  const customInstructions = instructions
    ? `

DOCUMENT-SPECIFIC UPDATE INSTRUCTIONS:
The document author has provided specific instructions for how this file should be updated. Pay extra attention to these instructions and follow them carefully:

"${instructions}"

These instructions take priority over the general rules below. Make sure your updates align with these specific guidelines.`
    : ''

  // Substitute variables in the prompt
  const variables = {
    docContents,
    docPath,
    docTitle,
    customInstructions,
  }

  return substituteVariables(promptTemplate, variables)
}

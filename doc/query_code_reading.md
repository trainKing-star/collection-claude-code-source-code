# query.ts 代码阅读文档：第二层 Harness

## 一、整体架构概述

`query.ts` 是 Claude Code 的核心引擎，位于 `src/query.ts:219` 的 `query()` 函数和 `src/query.ts:241` 的 `queryLoop()` 函数构成了整个代理系统的运行时骨架。与传统的单次 API 调用模式不同，这段代码明确承认并实现了**带状态的多轮执行**机制。

### 1.1 入口函数 query()

```typescript
export async function* query(
  params: QueryParams,
): AsyncGenerator<
  | StreamEvent
  | RequestStartEvent
  | Message
  | TombstoneMessage
  | ToolUseSummaryMessage,
  Terminal
>
```

`query()` 是一个异步生成器函数，它：

- 接收 `QueryParams` 参数，包含消息、系统提示、工具配置等
- 通过 `yield*` 将控制权委托给 `queryLoop()`
- 在循环正常返回后，通知所有已消费命令的完成状态
- 最终返回一个 `Terminal` 对象，标识循环结束的原因

这种设计使得 `query()` 本质上是一个**状态机包装器**，它管理生成器的生命周期并确保资源正确清理。

### 1.2 核心循环 queryLoop()

`queryLoop()` 是真正的工作引擎，它采用 `while(true)` 无限循环模式，通过状态对象在迭代之间传递上下文。每次迭代可能：

- 调用 API 并处理流式响应
- 执行工具并收集结果
- 触发各种压缩机制
- 根据恢复策略决定是否继续下一轮

---

## 二、状态机设计：跨迭代状态管理

### 2.1 State 类型定义

在 `src/query.ts:188-201`，系统定义了跨迭代携带的可变状态类型：

```typescript
type State = {
  messages: Message[]
  toolUseContext: ToolUseContext
  autoCompactTracking: AutoCompactTrackingState | undefined
     : number
  hasAttemptedReactiveCompact: boolean
  maxOutputTokensOverride: number | undefined
  pendingToolUseSummary: Promise<ToolUseSummaryMessage | null> | undefined
  stopHookActive: boolean | undefined
  turnCount: number
  transition: Continue | undefined
}
```

这是一个**精心设计的状态捆绑包**，将所有需要在迭代之间保持的上下文打包在一起：

| 字段 | 用途 |
|------|------|
| `messages` | 对话历史，在每轮结束后追加工具结果 |
| `toolUseContext` | 工具配置和执行上下文 |
| `autoCompactTracking` | 自动压缩的状态跟踪 |
| `maxOutputTokensRecoveryCount` | max_output_tokens 恢复尝试计数 |
| `hasAttemptedReactiveCompact` | 是否已尝试反应式压缩 |
| `pendingToolUseSummary` | 异步生成的工具使用摘要 |
| `stopHookActive` | 停止钩子是否正在阻塞 |
| `turnCount` | 当前回合计数 |
| `transition` | 上一次迭代继续的原因 |

### 2.2 状态初始化与更新

状态在循环开始时初始化（`src/query.ts:268`）：

```typescript
let state: State = {
  messages: params.messages,
  toolUseContext: params.toolUseContext,
  maxOutputTokensOverride: params.maxOutputTokensOverride,
  autoCompactTracking: undefined,
  stopHookActive: undefined,
  maxOutputTokensRecoveryCount: 0,
  hasAttemptedReactiveCompact: false,
  turnCount: 1,
  pendingToolUseSummary: undefined,
  transition: undefined,
}
```

在每次迭代结束时，通过构建新的 `State` 对象并赋值给 `state` 变量来实现状态更新（`src/query.ts:1608-1622`）：

```typescript
const next: State = {
  messages: [...messagesForQuery, ...assistantMessages, ...toolResults],
  toolUseContext: toolUseContextWithQueryTracking,
  autoCompactTracking: tracking,
  turnCount: nextTurnCount,
  maxOutputTokensRecoveryCount: 0,  // 重置计数器
  hasAttemptedReactiveCompact: false,  // 重置标志
  pendingToolUseSummary: nextPendingToolUseSummary,
  maxOutputTokensOverride: undefined,
  stopHookActive,
  transition: { reason: 'next_turn' },
}
state = next
```

这种模式确保了**不可变式状态更新**：每次迭代读取当前状态，产生新的状态对象，而不是直接修改可变状态。这对于调试和理解控制流至关重要。

---

## 三、上下文预处理管线

在每次 API 调用之前，系统会依次执行多个预处理步骤（`src/query.ts:365` 之后），这些步骤共同构成了**上下文压缩管线**：

```
┌─────────────────────────────────────────────────────────────┐
│                    消息预处理管线                             │
├─────────────────────────────────────────────────────────────┤
│  1. getMessagesAfterCompactBoundary()                       │
│     → 获取压缩边界后的消息                                    │
│                                                             │
│  2. applyToolResultBudget()                                 │
│     → 对聚合工具结果大小强制执行每条消息预算                   │
│                                                             │
│  3. snipCompactIfNeeded() (HISTORY_SNIP)                   │
│     → 历史裁剪，释放令牌空间                                  │
│                                                             │
│  4. microcompact()                                          │
│     → 微压缩，处理缓存编辑                                    │
│                                                             │
│  5. applyCollapsesIfNeeded() (CONTEXT_COLLAPSE)             │
│     → 上下文折叠，投影折叠视图                                │
│                                                             │
│  6. autocompact()                                           │
│     → 自动压缩，生成摘要                                      │
└─────────────────────────────────────────────────────────────┘
```

### 3.1 工具结果预算 (applyToolResultBudget)

在 `src/query.ts:380-397`，系统对工具结果大小执行每条消息预算：

```typescript
messagesForQuery = await applyToolResultBudget(
  messagesForQuery,
  toolUseContext.contentReplacementState,
  persistReplacements ? records => void recordContentReplacement(...) : undefined,
  new Set(
    toolUseContext.options.tools
      .filter(t => !Number.isFinite(t.maxResultSizeChars))
      .map(t => t.name),
  ),
)
```

这个机制确保单个工具结果不会无限膨胀，保护上下文空间。

### 3.2 历史裁剪 (HISTORY_SNIP)

在 `src/query.ts:405-417`，`snipCompactIfNeeded` 在微压缩之前运行：

```typescript
if (feature('HISTORY_SNIP')) {
  const snipResult = snipModule!.snipCompactIfNeeded(messagesForQuery)
  messagesForQuery = snipResult.messages
  snipTokensFreed = snipResult.tokensFreed
  if (snipResult.boundaryMessage) {
    yield snipResult.boundaryMessage
  }
}
```

注意 `snipTokensFreed` 被传递给 `autocompact`，使其阈值检查能反映 snip 删除的内容。

### 3.3 微压缩 (microcompact)

在 `src/query.ts:420-432`，微压缩在自动压缩之前应用：

```typescript
const microcompactResult = await deps.microcompact(
  messagesForQuery,
  toolUseContext,
  querySource,
)
messagesForQuery = microcompactResult.messages
const pendingCacheEdits = feature('CACHED_MICROCOMPACT')
  ? microcompactResult.compactionInfo?.pendingCacheEdits
  : undefined
```

微压缩处理缓存编辑，其边界消息可以延迟到 API 响应之后，以便使用实际的 `cache_deleted_input_tokens`。

### 3.4 上下文折叠 (CONTEXT_COLLAPSE)

在 `src/query.ts:448-462`，折叠视图在自动压缩之前运行：

```typescript
if (feature('CONTEXT_COLLAPSE') && contextCollapse) {
  const collapseResult = await contextCollapse.applyCollapsesIfNeeded(
    messagesForQuery,
    toolUseContext,
    querySource,
  )
  messagesForQuery = collapseResult.messages
}
```

关键注释说明：折叠视图是对 REPL 完整历史的运行时投影，摘要消息存储在折叠存储中而不是 REPL 数组中。这使得折叠能跨回合持久化。

### 3.5 自动压缩 (autocompact)

在 `src/query.ts:469-527`，自动压缩是最后也是最重要的预处理步骤：

```typescript
const { compactionResult, consecutiveFailures } = await deps.autocompact(
  messagesForQuery,
  toolUseContext,
  {
    systemPrompt,
    userContext,
    systemContext,
    toolUseContext,
    forkContextMessages: messagesForQuery,
  },
  querySource,
  tracking,
  snipTokensFreed,
)
```

如果触发压缩，系统会：

1. 记录压缩前后的令牌计数
2. 计算 `taskBudgetRemaining`（用于服务器端预算追踪）
3. 重置 `tracking` 状态
4. 生成压缩后的消息并 yield

---

## 四、恢复机制：代理的自我救援

Claude Code 实现了一套完整的**多级恢复机制**，用于在各种错误情况下继续执行：

### 4.1 Prompt Too Long 恢复

当遇到 `413 Prompt Too Long` 错误时，系统按优先级尝试两种恢复路径（`src/query.ts:1030-1085`）：

**第一级：折叠排空 (collapse_drain_retry)**

```typescript
if (
  feature('CONTEXT_COLLAPSE') &&
  contextCollapse &&
  state.transition?.reason !== 'collapse_drain_retry'
) {
  const drained = contextCollapse.recoverFromOverflow(
    messagesForQuery,
    querySource,
  )
  if (drained.committed > 0) {
    state = {
      ...state,
      messages: drained.messages,
      transition: { reason: 'collapse_drain_retry', committed: drained.committed },
    }
    continue
  }
}
```

折叠排空是廉价操作，保持细粒度上下文。

**第二级：反应式压缩 (reactive_compact_retry)**

如果折叠排空未能解决问题，系统尝试反应式压缩：

```typescript
if ((isWithheld413 || isWithheldMedia) && reactiveCompact) {
  const compacted = await reactiveCompact.tryReactiveCompact({
    hasAttempted: hasAttemptedReactiveCompact,
    querySource,
    aborted: toolUseContext.abortController.signal.aborted,
    messages: messagesForQuery,
    cacheSafeParams: { ... },
  })
  if (compacted) {
    state = {
      ...state,
      messages: postCompactMessages,
      hasAttemptedReactiveCompact: true,
      transition: { reason: 'reactive_compact_retry' },
    }
    continue
  }
}
```

### 4.2 Max Output Tokens 恢复

当达到输出令牌限制时，系统执行升级重试策略（`src/query.ts:1095-1140`）：

**第一级：升级重试**

如果使用了默认的 8k 上限并达到限制，系统以 64k 上限重试：

```typescript
if (
  capEnabled &&
  maxOutputTokensOverride === undefined &&
  !process.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS
) {
  state = {
    ...state,
    maxOutputTokensOverride: ESCALATED_MAX_TOKENS,
    transition: { reason: 'max_output_tokens_escalate' },
  }
  continue
}
```

**第二级：多回合恢复**

如果升级重试也达到限制，系统注入恢复消息并继续：

```typescript
if (maxOutputTokensRecoveryCount < MAX_OUTPUT_TOKENS_RECOVERY_LIMIT) {
  const recoveryMessage = createUserMessage({
    content: `输出令牌限制已达到。直接继续 — 无需道歉，无需回顾您正在做什么。` +
             `如果中断发生在思考过程中，请从中断点继续。将剩余工作分解成更小的部分。`,
    isMeta: true,
  })
  state = {
    ...state,
    messages: [...messagesForQuery, ...assistantMessages, recoveryMessage],
    maxOutputTokensRecoveryCount: maxOutputTokensRecoveryCount + 1,
    transition: { reason: 'max_output_tokens_recovery', attempt: ... },
  }
  continue
}
```

### 4.3 模型回退 (Model Fallback)

当遇到流量限制等问题时，系统支持自动切换到备用模型（`src/query.ts:790-845`）：

```typescript
if (innerError instanceof FallbackTriggeredError && fallbackModel) {
  currentModel = fallbackModel
  attemptWithFallback = true

  // 清除助手消息，因为我们将重试整个请求
  yield* yieldMissingToolResultBlocks(assistantMessages, 'Model fallback triggered')
  assistantMessages.length = 0
  toolResults.length = 0
  // ...
  continue
}
```

---

## 五、令牌预算系统

Claude Code 实现了精细的令牌预算控制机制（`src/query/tokenBudget.ts`）：

### 5.1 BudgetTracker

```typescript
type BudgetTracker = {
  continuationCount: number
  lastDeltaTokens: number
  lastGlobalTurnTokens: number
  startedAt: number
}
```

### 5.2 预算决策

```typescript
function checkTokenBudget(
  tracker: BudgetTracker,
  agentId: string | undefined,
  budget: number | null,
  globalTurnTokens: number,
): TokenBudgetDecision
```

系统根据以下条件决定是否继续：

1. **基础阈值检查**：如果 `turnTokens < budget * 0.9`，继续
2. **递减检测**：如果连续 3 次迭代的增量都小于 500 tokens，判定为收益递减
3. **提前停止**：如果收益递减或已达到继续次数阈值，停止并报告完成事件

```typescript
const isDiminishing =
  tracker.continuationCount >= 3 &&
  deltaSinceLastCheck < DIMINISHING_THRESHOLD &&
  tracker.lastDeltaTokens < DIMINISHING_THRESHOLD

if (!isDiminishing && turnTokens < budget * COMPLETION_THRESHOLD) {
  return { action: 'continue', nudgeMessage: getBudgetContinuationMessage(...) }
}
```

---

## 六、停止钩子 (Stop Hooks)

停止钩子提供了一种在回合结束时阻塞的权力（`src/query.ts:1185-1205`）：

```typescript
if (stopHookActive) {
  const next: State = {
    messages: [...messagesForQuery, ...assistantMessages],
    toolUseContext,
    autoCompactTracking: tracking,
    maxOutputTokensRecoveryCount: 0,
    hasAttemptedReactiveCompact,
    maxOutputTokensOverride: undefined,
    pendingToolUseSummary: undefined,
    stopHookActive: true,
    turnCount,
    transition: { reason: 'stop_hook_blocking' },
  }
  state = next
  continue
}
```

注意：系统会防止在 prompt-too-long 错误上运行停止钩子，因为这会导致死亡螺旋：错误 → 钩子阻塞 → 重试 → 错误 → 钩子再次注入更多令牌。

---

## 七、Harness Engineering 的核心启示

### 7.1 状态机思维 vs 措辞思维

Claude Code 的设计哲学区分了两种工程范式：

| 维度 | Prompt Engineering | Harness Engineering |
|------|-------------------|-------------------|
| 核心关注点 | 措辞和表述 | 状态机和控制流 |
| 关键问题 | "模型应该成为什么样的" | "系统实际上如何运行" |
| 设计重心 | 输入质量 | 运行时行为控制 |

### 7.2 可靠代理系统的四大支柱

通过 `query.ts` 的实现，我们可以清晰地看到可靠代理系统的四大支柱：

**1. 预算概念 (Budget Concepts)**

- `taskBudget` - 整个智能体回合的令牌预算
- `tokenBudget` - 令牌预算追踪和递减检测
- `maxResultSizeChars` - 工具结果大小限制

**2. 恢复概念 (Recovery Concepts)**

- `maxOutputTokensRecoveryCount` - 输出限制恢复
- `hasAttemptedReactiveCompact` - 反应式压缩恢复
- `transition` 状态追踪 - 记录恢复路径

**3. 上下文膨胀自救机制 (Self-Rescue Mechanisms)**

- `autocompact` - 自动压缩摘要
- `reactiveCompact` - 反应式压缩
- `contextCollapse` - 折叠排空
- `snipCompact` - 历史裁剪

**4. 工具调用失败后继续推进的能力**

- 流式工具执行 (`StreamingToolExecutor`)
- 工具结果累积到下一轮
- 中断恢复和状态保持

### 7.3 上下文控制权的归属

`query.ts` 最重要的设计原则之一是：**在 API 调用发生之前，尽量把控制权收回到运行时一侧**。

这通过多层预处理实现，每一层都可能：
- 减少发送给 API 的令牌数
- 触发压缩或折叠
- 修改消息内容

这确保了 Claude Code 不是简单地"调用 API 并希望得到好结果"，而是主动管理自己的上下文空间。

---

## 八、关键代码位置索引

| 功能 | 文件位置 |
|------|----------|
| query() 入口函数 | `src/query.ts:219` |
| queryLoop() 核心循环 | `src/query.ts:241` |
| State 类型定义 | `src/query.ts:188-201` |
| 状态初始化 | `src/query.ts:268-282` |
| 消息预处理管线 | `src/query.ts:365-527` |
| 工具执行 | `src/query.ts:1270-1315` |
| Prompt Too Long 恢复 | `src/query.ts:1030-1085` |
| Max Output Tokens 恢复 | `src/query.ts:1095-1140` |
| 模型回退处理 | `src/query.ts:790-845` |
| 令牌预算检查 | `src/query/tokenBudget.ts:51-93` |
| 状态更新（继续点） | `src/query.ts:1608-1622` |

---

## 九、总结

`query.ts` 展示了一个成熟的代理运行时设计：

1. **承认复杂性**：带状态的多轮执行是代理系统的本质特征，而非需要隐藏的实现细节

2. **系统化恢复**：通过多级恢复机制，系统能够在各种错误情况下继续运行，而不是简单地失败

3. **主动上下文管理**：在 API 调用之前进行多种压缩和预处理，主动控制上下文膨胀

4. **可追踪的状态流**：通过不可变状态更新和 `transition` 字段，系统行为可以被完整追踪和调试

5. **Harness Engineering 作为独立学科**：这不仅仅是"更好的 prompt engineering"，而是一种全新的系统设计思维方式
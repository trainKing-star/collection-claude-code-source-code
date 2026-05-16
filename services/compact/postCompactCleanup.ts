import { feature } from 'bun:bundle'
import type { QuerySource } from '../../constants/querySource.js'
import { clearSystemPromptSections } from '../../constants/systemPromptSections.js'
import { getUserContext } from '../../context.js'
import { clearSpeculativeChecks } from '../../tools/BashTool/bashPermissions.js'
import { clearClassifierApprovals } from '../../utils/classifierApprovals.js'
import { resetGetMemoryFilesCache } from '../../utils/claudemd.js'
import { clearSessionMessagesCache } from '../../utils/sessionStorage.js'
import { clearBetaTracingState } from '../../utils/telemetry/betaSessionTracing.js'
import { resetMicrocompactState } from './microCompact.js'

/**
 * 在压缩后运行缓存和跟踪状态的清理。
 * 在自动压缩和手动/compact后调用，以释放
 * 被压缩无效化的跟踪结构所占用的内存。
 *
 * 注意：我们有意不在此清除调用的技能内容。
 * 技能内容必须在多次压缩中存活，以便
 * createSkillAttachmentIfNeeded()可以在后续压缩附件中包含完整的技能文本。
 *
 * querySource：传递压缩查询的源，以便我们可以跳过
 * 会破坏主线程模块级状态的重置。子代理
 * (agent:*) 在同一进程中运行并共享模块级状态
 * (context-collapse存储、getMemoryFiles一次性钩子标志、
 * getUserContext缓存)；当子代理压缩时重置这些
 * 会损坏主线程的状态。所有压缩调用者都应
 * 传递querySource — undefined仅对真正主线程专用的调用者安全
 * (/compact, /clear)。
 */
export function runPostCompactCleanup(querySource?: QuerySource): void {
  // 子代理 (agent:*) 在同一进程中运行并与主线程共享模块级
  // 状态。仅为主线程压缩重置主线程模块级状态
  // (context-collapse, 内存文件缓存)。
  // 与isMainThread (index.ts:188) 使用相同的startsWith模式。
  const isMainThreadCompact =
    querySource === undefined ||
    querySource.startsWith('repl_main_thread') ||
    querySource === 'sdk'

  resetMicrocompactState()
  if (feature('CONTEXT_COLLAPSE')) {
    if (isMainThreadCompact) {
      /* eslint-disable @typescript-eslint/no-require-imports */
      ;(
        require('../contextCollapse/index.js') as typeof import('../contextCollapse/index.js')
      ).resetContextCollapse()
      /* eslint-enable @typescript-eslint/no-require-imports */
    }
  }
  if (isMainThreadCompact) {
    // getUserContext是一个记忆化的外层包装getClaudeMds() →
    // getMemoryFiles()。如果只清除内部的getMemoryFiles缓存，
    // 下一回合会命中getUserContext缓存，永远不会到达
    // getMemoryFiles()，因此武装的InstructionsLoaded钩子永远不会触发。
    // 手动/compact已经在其调用站点明确清除了这一点；
    // 自动压缩和反应压缩没有 — 这集中了清除
    // 以便所有压缩路径行为一致。
    getUserContext.cache.clear?.()
    resetGetMemoryFilesCache('compact')
  }
  clearSystemPromptSections()
  clearClassifierApprovals()
  clearSpeculativeChecks()
  // 有意不调用resetSentSkillNames()：压缩后重新注入完整的
  // skill_listing（约4K令牌）纯粹是缓存创建。
  // 模型在模式中仍然有SkillTool，invoked_skills保留使用的
  // 技能，动态添加由skillChangeDetector /
  // cacheUtils重置处理。有关完整理由，请参见compactConversation()。
  clearBetaTracingState()
  if (feature('COMMIT_ATTRIBUTION')) {
    void import('../../utils/attributionHooks.js').then(m =>
      m.sweepFileContentCache(),
    )
  }
  clearSessionMessagesCache()
}

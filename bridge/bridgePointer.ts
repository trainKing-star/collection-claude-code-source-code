import { mkdir, readFile, stat, unlink, writeFile } from 'fs/promises'
import { dirname, join } from 'path'
import { z } from 'zod/v4'
import { logForDebugging } from '../utils/debug.js'
import { isENOENT } from '../utils/errors.js'
import { getWorktreePathsPortable } from '../utils/getWorktreePathsPortable.js'
import { lazySchema } from '../utils/lazySchema.js'
import {
  getProjectsDir,
  sanitizePath,
} from '../utils/sessionStoragePortable.js'
import { jsonParse, jsonStringify } from '../utils/slowOperations.js'

/**
 * 工作树扇出的上限。git worktree list 自然是有界的
 *（50 已经很多了），但这会限制并行 stat() 突发并防止
 * 病理设置。超过此值，--continue 会回退到仅当前目录。
 */
const MAX_WORKTREE_FANOUT = 50

/**
 * 远程控制会话的崩溃恢复指针。
 *
 * 在桥接会话创建后立即写入，在会话期间定期
 * 刷新，并在干净关闭时清除。如果进程
 * 不正常死亡（崩溃、kill -9、终端关闭），指针
 * 会保留。下次启动时，`claude remote-control` 会检测到它并
 * 提供通过 #20460 中的 --session-id 流程恢复。
 *
 * 陈旧性检查是针对文件的 mtime（不是嵌入的时间戳）
 * 因此使用相同内容的定期重写可以作为刷新 —
 * 与后端的滚动 BRIDGE_LAST_POLL_TTL（4h）语义匹配。
 * 已经轮询了 5+ 小时然后崩溃的桥接器仍然有一个
 * 新鲜指针，只要刷新在窗口内运行。
 *
 * 按工作目录范围划分（与转录 JSONL 文件一起），以便
 * 不同仓库中的两个并发桥接器不会相互干扰。
 */

export const BRIDGE_POINTER_TTL_MS = 4 * 60 * 60 * 1000

const BridgePointerSchema = lazySchema(() =>
  z.object({
    sessionId: z.string(),
    environmentId: z.string(),
    source: z.enum(['standalone', 'repl']),
  }),
)

export type BridgePointer = z.infer<ReturnType<typeof BridgePointerSchema>>

export function getBridgePointerPath(dir: string): string {
  return join(getProjectsDir(), sanitizePath(dir), 'bridge-pointer.json')
}

/**
 * 写入指针。也用于在长时间会话期间刷新 mtime —
 * 使用相同 ID 调用是一种廉价的无内容更改写入，会更新
 * 陈旧性时钟。尽最大努力 — 崩溃恢复文件本身绝不能
 * 导致崩溃。记录错误并吞掉错误。
 */
export async function writeBridgePointer(
  dir: string,
  pointer: BridgePointer,
): Promise<void> {
  const path = getBridgePointerPath(dir)
  try {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, jsonStringify(pointer), 'utf8')
    logForDebugging(`[bridge:pointer] wrote ${path}`)
  } catch (err: unknown) {
    logForDebugging(`[bridge:pointer] write failed: ${err}`, { level: 'warn' })
  }
}

/**
 * 读取指针及其年龄（自上次写入以来的毫秒数）。直接操作
 * 并处理错误 — 无存在检查（CLAUDE.md TOCTOU 规则）。在任何失败时返回
 * null：文件缺失、JSON 损坏、模式不匹配或
 * 陈旧（mtime > 4h 前）。陈旧/无效指针会被删除，以免
 * 在后��已 GC 环境后继续重新提示。
 */
export async function readBridgePointer(
  dir: string,
): Promise<(BridgePointer & { ageMs: number }) | null> {
  const path = getBridgePointerPath(dir)
  let raw: string
  let mtimeMs: number
  try {
    // stat for mtime (staleness anchor), then read. Two syscalls, but both
    // are needed — mtime IS the data we return, not a TOCTOU guard.
    mtimeMs = (await stat(path)).mtimeMs
    raw = await readFile(path, 'utf8')
  } catch {
    return null
  }

  const parsed = BridgePointerSchema().safeParse(safeJsonParse(raw))
  if (!parsed.success) {
    logForDebugging(`[bridge:pointer] invalid schema, clearing: ${path}`)
    await clearBridgePointer(dir)
    return null
  }

  const ageMs = Math.max(0, Date.now() - mtimeMs)
  if (ageMs > BRIDGE_POINTER_TTL_MS) {
    logForDebugging(`[bridge:pointer] stale (>4h mtime), clearing: ${path}`)
    await clearBridgePointer(dir)
    return null
  }

  return { ...parsed.data, ageMs }
}

/**
 * 用于 `--continue` 的工作树感知读取。REPL 桥接器将其指针
 * 写入 `getOriginalCwd()`，EnterWorktreeTool/activeWorktreeSession 可以
 * 将其变更为工作树路径 — 但 `claude remote-control --continue` 运行时
 * `resolve('.')` = shell CWD。这会在 git 工作树
 * 兄弟节点中扇出以找到最新的指针，匹配 /resume 的语义。
 *
 * 快速路径：首先检查 `dir`。只有在
 * 错过时才会执行 `git worktree list` — 常见情况（指针在启动目录中）是一次 stat，零次
 * exec。扇出读取并行运行；上限为 MAX_WORKTREE_FANOUT。
 *
 * 返回指针及其找到的目录，以便调用者可以在恢复失败时清除
 * 正确的文件。
 */
export async function readBridgePointerAcrossWorktrees(
  dir: string,
): Promise<{ pointer: BridgePointer & { ageMs: number }; dir: string } | null> {
  // Fast path: current dir. Covers standalone bridge (always matches) and
  // REPL bridge when no worktree mutation happened.
  const here = await readBridgePointer(dir)
  if (here) {
    return { pointer: here, dir }
  }

  // Fanout: scan worktree siblings. getWorktreePathsPortable has a 5s
  // timeout and returns [] on any error (not a git repo, git not installed).
  const worktrees = await getWorktreePathsPortable(dir)
  if (worktrees.length <= 1) return null
  if (worktrees.length > MAX_WORKTREE_FANOUT) {
    logForDebugging(
      `[bridge:pointer] ${worktrees.length} worktrees exceeds fanout cap ${MAX_WORKTREE_FANOUT}, skipping`,
    )
    return null
  }

  // Dedupe against `dir` so we don't re-stat it. sanitizePath normalizes
  // case/separators so worktree-list output matches our fast-path key even
  // on Windows where git may emit C:/ vs stored c:/.
  const dirKey = sanitizePath(dir)
  const candidates = worktrees.filter(wt => sanitizePath(wt) !== dirKey)

  // Parallel stat+read. Each readBridgePointer is a stat() that ENOENTs
  // for worktrees with no pointer (cheap) plus a ~100-byte read for the
  // rare ones that have one. Promise.all → latency ≈ slowest single stat.
  const results = await Promise.all(
    candidates.map(async wt => {
      const p = await readBridgePointer(wt)
      return p ? { pointer: p, dir: wt } : null
    }),
  )

  // Pick freshest (lowest ageMs). The pointer stores environmentId so
  // resume reconnects to the right env regardless of which worktree
  // --continue was invoked from.
  let freshest: {
    pointer: BridgePointer & { ageMs: number }
    dir: string
  } | null = null
  for (const r of results) {
    if (r && (!freshest || r.pointer.ageMs < freshest.pointer.ageMs)) {
      freshest = r
    }
  }
  if (freshest) {
    logForDebugging(
      `[bridge:pointer] fanout found pointer in worktree ${freshest.dir} (ageMs=${freshest.pointer.ageMs})`,
    )
  }
  return freshest
}

/**
 * 删除指针。幂等 — 当进程
 * 之前干净关闭时，ENOENT 是预期的。
 */
export async function clearBridgePointer(dir: string): Promise<void> {
  const path = getBridgePointerPath(dir)
  try {
    await unlink(path)
    logForDebugging(`[bridge:pointer] cleared ${path}`)
  } catch (err: unknown) {
    if (!isENOENT(err)) {
      logForDebugging(`[bridge:pointer] clear failed: ${err}`, {
        level: 'warn',
      })
    }
  }
}

function safeJsonParse(raw: string): unknown {
  try {
    return jsonParse(raw)
  } catch {
    return null
  }
}

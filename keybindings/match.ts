import type { Key } from '../ink.js'
import type { ParsedBinding, ParsedKeystroke } from './types.js'

/**
 * Ink的Key类型中我们关心用于匹配的修饰键。
 * 注意：Key中的`fn`被有意排除，因为它很少使用且
 * 在终端应用程序中通常不可配置。
 */
type InkModifiers = Pick<Key, 'ctrl' | 'shift' | 'meta' | 'super'>

/**
 * 从Ink Key对象中提取修饰键。
 * 此函数确保我们显式提取我们关心的修饰键。
 */
function getInkModifiers(key: Key): InkModifiers {
  return {
    ctrl: key.ctrl,
    shift: key.shift,
    meta: key.meta,
    super: key.super,
  }
}

/**
 * 从Ink的Key + input中提取标准化的键名。
 * 将Ink的布尔标志（key.escape, key.return等）映射到字符串名称，
 * 以匹配我们的ParsedKeystroke.key格式。
 */
export function getKeyName(input: string, key: Key): string | null {
  if (key.escape) return 'escape'
  if (key.return) return 'enter'
  if (key.tab) return 'tab'
  if (key.backspace) return 'backspace'
  if (key.delete) return 'delete'
  if (key.upArrow) return 'up'
  if (key.downArrow) return 'down'
  if (key.leftArrow) return 'left'
  if (key.rightArrow) return 'right'
  if (key.pageUp) return 'pageup'
  if (key.pageDown) return 'pagedown'
  if (key.wheelUp) return 'wheelup'
  if (key.wheelDown) return 'wheeldown'
  if (key.home) return 'home'
  if (key.end) return 'end'
  if (input.length === 1) return input.toLowerCase()
  return null
}

/**
 * 检查Ink Key和ParsedKeystroke之间的所有修饰键是否匹配。
 *
 * Alt和Meta：Ink历史上将`key.meta`设置为Alt/Option。配置中的`meta`
 * 修饰键被视为`alt`的别名 — 当`key.meta`为true时两者都匹配。
 *
 * Super（Cmd/Win）：与alt/meta不同。仅通过kitty
 * 键盘协议在支持的终端上到达。`cmd`/`super`绑定在
 * 不发送它的终端上根本不会触发。
 */
function modifiersMatch(
  inkMods: InkModifiers,
  target: ParsedKeystroke,
): boolean {
  // Check ctrl modifier
  if (inkMods.ctrl !== target.ctrl) return false

  // Check shift modifier
  if (inkMods.shift !== target.shift) return false

  // Alt and meta both map to key.meta in Ink (terminal limitation)
  // So we check if EITHER alt OR meta is required in target
  const targetNeedsMeta = target.alt || target.meta
  if (inkMods.meta !== targetNeedsMeta) return false

  // Super (cmd/win) is a distinct modifier from alt/meta
  if (inkMods.super !== target.super) return false

  return true
}

/**
 * 检查ParsedKeystroke是否匹配给定的Ink input + Key。
 *
 * 显示文本将显示平台适当的名称（macOS上为opt，其他地方为alt）。
 */
export function matchesKeystroke(
  input: string,
  key: Key,
  target: ParsedKeystroke,
): boolean {
  const keyName = getKeyName(input, key)
  if (keyName !== target.key) return false

  const inkMods = getInkModifiers(key)

  // 怪癖：按下escape时，Ink设置key.meta=true（见input-event.ts）。
  // 这是终端中转义序列工作方式的遗留行为。
  // 我们需要在匹配escape键本身时忽略meta修饰键，
  // 否则像"escape"（无修饰键）这样的绑定永远不会匹配。
  if (key.escape) {
    return modifiersMatch({ ...inkMods, meta: false }, target)
  }

  return modifiersMatch(inkMods, target)
}

/**
 * 检查Ink的Key + input是否匹配解析绑定的第一个按键。
 * 仅适用于单按键绑定（阶段1）。
 */
export function matchesBinding(
  input: string,
  key: Key,
  binding: ParsedBinding,
): boolean {
  if (binding.chord.length !== 1) return false
  const keystroke = binding.chord[0]
  if (!keystroke) return false
  return matchesKeystroke(input, key, keystroke)
}

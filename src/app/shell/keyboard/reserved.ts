import { shortcutCode } from '@/app/shell/keyboard/layout'

/**
 * Keys the editor uses with ⌘ or Ctrl. The browser has its own use for most, such as bookmarking
 * the page, which must not happen even when the shortcut has nothing to do.
 */
const WITH_MOD: ReadonlySet<string> = new Set([
  ...'ABDEGHJKLNOSTWYZ'.split('').map((letter) => `Key${letter}`),
  ...['0', '1', '2'].map((digit) => `Digit${digit}`),
  'Backslash',
  'BracketLeft',
  'BracketRight'
])
const WITH_MOD_AND_ALT: ReadonlySet<string> = new Set(['KeyB', 'KeyK'])

export function isReservedShortcut(event: KeyboardEvent): boolean {
  if (!event.metaKey && !event.ctrlKey) return false
  return (event.altKey ? WITH_MOD_AND_ALT : WITH_MOD).has(shortcutCode(event))
}

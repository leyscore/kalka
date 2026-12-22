import { compact } from 'es-toolkit/array'

export type ShortcutPlatform = 'mac' | 'windows' | 'linux'

type Modifiers = Record<string, string>

/** How each platform writes the modifiers, in the order it writes them. */
const APPLE_MODIFIERS: Modifiers = { CTRL: '⌃', ALT: '⌥', SHIFT: '⇧', MOD: '⌘' }
const PC_MODIFIERS: Modifiers = { MOD: 'Ctrl', CTRL: 'Ctrl', ALT: 'Alt', SHIFT: 'Shift' }

/** The same modifiers as tinykeys names them. */
const BINDING_MODIFIERS: Modifiers = {
  MOD: '$mod',
  CTRL: 'Control',
  META: 'Meta',
  ALT: 'Alt',
  SHIFT: 'Shift'
}

const PUNCTUATION_CODES: Record<string, string> = {
  '[': 'BracketLeft',
  ']': 'BracketRight',
  '/': 'Slash'
}

/** The platform whose modifier keys to show. */
export function shortcutPlatform(userAgent = navigator.userAgent): ShortcutPlatform {
  if (/Mac|iP(?:hone|ad|od)/u.test(userAgent)) return 'mac'
  return userAgent.includes('Win') ? 'windows' : 'linux'
}

function formatCombo(combo: string, platform: ShortcutPlatform): string {
  const [modifiers, joint] = platform === 'mac' ? [APPLE_MODIFIERS, ''] : [PC_MODIFIERS, '+']
  const tokens = compact(combo.split('+'))
  const held = Object.keys(modifiers).filter((modifier) => tokens.includes(modifier))
  const keys = tokens.filter((token) => !(token in modifiers))
  return [...held.map((modifier) => modifiers[modifier]), ...keys].join(joint)
}

/** Portable tokens such as `MOD+SHIFT+K` as a platform writes them: `⇧⌘K` or `Ctrl+Shift+K`. */
export function formatShortcut(
  shortcut: string | undefined,
  platform = shortcutPlatform()
): string | undefined {
  if (!shortcut) return undefined
  const combos = shortcut.split(' ')
  return combos.map((combo) => formatCombo(combo, platform)).join(' ')
}

/**
 * The key's place on the keyboard rather than what it types, which Option, Shift and the layout
 * change: Option+H types ˙ on a Mac.
 */
function keyCode(key: string): string {
  if (/^[A-Z]$/u.test(key)) return `Key${key}`
  if (/^\d$/u.test(key)) return `Digit${key}`
  return PUNCTUATION_CODES[key] ?? key
}

/** Portable tokens such as `MOD+SHIFT+K` as a tinykeys binding: `$mod+Shift+KeyK`. */
export function shortcutBinding(shortcut: string): string {
  return shortcut
    .split('+')
    .map((token) => BINDING_MODIFIERS[token] ?? keyCode(token))
    .join('+')
}

export type ShortcutPlatform = 'mac' | 'windows' | 'linux'

/** Modifier tokens and the names a platform shows for them, in the order it lists them. */
type ModifierNames = readonly (readonly [token: string, name: string])[]

const MAC_MODIFIERS: ModifierNames = [
  ['CTRL', '⌃'],
  ['ALT', '⌥'],
  ['SHIFT', '⇧'],
  ['MOD', '⌘']
]
const PC_MODIFIERS: ModifierNames = [
  ['MOD', 'Ctrl'],
  ['CTRL', 'Ctrl'],
  ['ALT', 'Alt'],
  ['SHIFT', 'Shift']
]

export function shortcutPlatform(userAgent = navigator.userAgent): ShortcutPlatform {
  if (/Mac|iP(?:hone|ad|od)/.test(userAgent)) return 'mac'
  return userAgent.includes('Win') ? 'windows' : 'linux'
}

/** `MOD+SHIFT+Z` as the platform writes it: ⇧⌘Z on a Mac, Ctrl+Shift+Z elsewhere. */
function formatCombo(combo: string, mac: boolean): string {
  const names = mac ? MAC_MODIFIERS : PC_MODIFIERS
  const tokens = combo.split('+').filter((token) => token !== '')
  const held = names.filter(([token]) => tokens.includes(token)).map(([, name]) => name)
  const keys = tokens.filter((token) => !names.some(([modifier]) => modifier === token))
  return [...held, ...keys].join(mac ? '' : '+')
}

/** A menu's shortcut for people to read; one of several presses keeps the spaces between them. */
export function formatShortcut(
  shortcut: string | undefined,
  platform = shortcutPlatform()
): string | undefined {
  if (!shortcut) return undefined
  const combos = shortcut.split(' ').map((combo) => formatCombo(combo, platform === 'mac'))
  return combos.join(' ')
}

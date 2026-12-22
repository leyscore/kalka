import { expect, test } from 'bun:test'

import { formatShortcut, shortcutPlatform } from '#vue/editor/commands/shortcut'

test.each([
  ['MOD+D', '⌘D', 'Ctrl+D'],
  ['SHIFT+A', '⇧A', 'Shift+A'],
  ['MOD+SHIFT+H', '⇧⌘H', 'Ctrl+Shift+H'],
  ['MOD+ALT+K', '⌥⌘K', 'Ctrl+Alt+K']
])('%s is written %s on a Mac and %s elsewhere', (shortcut, mac, elsewhere) => {
  expect(formatShortcut(shortcut, 'mac')).toBe(mac)
  expect(formatShortcut(shortcut, 'windows')).toBe(elsewhere)
  expect(formatShortcut(shortcut, 'linux')).toBe(elsewhere)
})

test.each([
  ['Macintosh; Intel Mac OS X 10_15_7', 'mac'],
  ['Windows NT 10.0; Win64; x64', 'windows'],
  ['X11; Linux x86_64', 'linux']
] as const)('a browser on “%s” runs on %s', (system, platform) => {
  expect(shortcutPlatform(`Mozilla/5.0 (${system})`)).toBe(platform)
})

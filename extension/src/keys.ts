// Keyboard shortcuts as the person's computer writes them.
const isMac = /mac/i.test(navigator.platform)

export const KEYS = isMac
  ? { copy: '⌘C', copyCode: '⌥⌘C', paste: '⌘V', inspect: '⌥⇧K' }
  : { copy: 'Ctrl C', copyCode: 'Ctrl Alt C', paste: 'Ctrl V', inspect: 'Alt Shift K' }

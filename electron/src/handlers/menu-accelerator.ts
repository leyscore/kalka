const MODIFIERS = new Set([
  'cmd',
  'command',
  'ctrl',
  'control',
  'cmdorctrl',
  'commandorcontrol',
  'alt',
  'option',
  'altgr',
  'super',
  'meta'
])

/**
 * Whether the system should catch a menu item's accelerator itself. On Windows and Linux a key
 * the menu registers is taken before the page sees it, even while typing in a text field: a bare
 * `I` would open the eyedropper from the agent chat. Keys without Ctrl, Alt or Cmd, Shift
 * included, stay shown in the menu but are left to the editor's own shortcuts, which ignore text
 * fields. The Mac hands keys to the page first, so it keeps every accelerator.
 */
export function registersAccelerator(accelerator: string, platform: NodeJS.Platform): boolean {
  if (platform === 'darwin') return true
  return accelerator
    .split('+')
    .slice(0, -1)
    .some((part) => MODIFIERS.has(part.toLowerCase()))
}

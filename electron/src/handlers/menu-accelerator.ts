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

/** A key without Ctrl, Alt or Cmd, Shift included, such as `I`, `Shift+A` or Backspace. */
export function isBareAccelerator(accelerator: string): boolean {
  return !accelerator
    .split('+')
    .slice(0, -1)
    .some((part) => MODIFIERS.has(part.toLowerCase()))
}

/**
 * Whether the system should catch a menu item's accelerator itself. On Windows and Linux a key
 * the menu registers is taken before the page sees it, even while typing in a text field: a bare
 * `I` would open the eyedropper from the agent chat. Bare keys stay shown in the menu but are left
 * to the editor's own shortcuts, which ignore text fields. The Mac cannot leave a shown
 * accelerator out (`registerAccelerator` is Windows and Linux only): `runsMenuClick` covers it.
 */
export function registersAccelerator(accelerator: string, platform: NodeJS.Platform): boolean {
  return platform === 'darwin' || !isBareAccelerator(accelerator)
}

/**
 * Whether a menu item's click should run. On the Mac the page sees a key first and the menu gets
 * it only when the page left it alone, which is what the editor does while text is typed in a
 * field, the agent chat or a text layer: a bare key coming from there is typing, not a command.
 * The editor's own shortcuts already run that key everywhere else, so the menu never needs to.
 */
export function runsMenuClick(
  accelerator: string | undefined,
  triggeredByAccelerator: boolean | undefined
): boolean {
  return !(triggeredByAccelerator && accelerator && isBareAccelerator(accelerator))
}

/** Whether something takes typed text: a field, or an element being edited in place. */
export function isInputElement(target: EventTarget | null | undefined): boolean {
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return true
  return target instanceof HTMLElement && target.isContentEditable
}

export function isEditing(event: Event): boolean {
  return event.composedPath().some(isInputElement)
}

function cameThrough(event: Event, selector: string): boolean {
  return event
    .composedPath()
    .some((target) => target instanceof Element && target.matches(selector))
}

/** Whether a plain Enter or Space presses the button in focus. */
export function isButtonActivation(event: KeyboardEvent): boolean {
  const { code, metaKey, ctrlKey, altKey, shiftKey } = event
  if (metaKey || ctrlKey || altKey || shiftKey) return false
  return (code === 'Enter' || code === 'Space') && cameThrough(event, 'button')
}

/** Whether a key was pressed inside a picker, a dialog, a list or a menu, which keep their keys. */
export function isInOverlay(event: Event): boolean {
  return cameThrough(
    event,
    '[data-picker-content], [role="dialog"], [role="listbox"], [role="menu"]'
  )
}

/**
 * Whether a popover, a menu or a dialog is open. One fading out after closing no longer counts,
 * nor one that leaves the editor's keys working, such as the editor tour.
 */
export function hasOpenLayer(): boolean {
  const open = '[data-dismissable-layer]:not([data-state="closed"]):not([data-keeps-shortcuts])'
  return document.querySelector(open) !== null
}

/** Controls whose arrow keys change their own value or choice. */
const ARROW_KEY_ROLES = [
  'slider',
  'spinbutton',
  'listbox',
  'menu',
  'menubar',
  'radiogroup',
  'tablist',
  'tree',
  'grid'
]
const ARROW_KEY_CONTROLS = ['select', ...ARROW_KEY_ROLES.map((role) => `[role="${role}"]`)].join(
  ', '
)

/** Whether the control in focus takes the arrow keys, so they must not also nudge the layers. */
export function ownsArrowKeys(event: Event): boolean {
  return cameThrough(event, ARROW_KEY_CONTROLS)
}

/** Whether text of the interface is selected, such as a message of the agent, for copying. */
export function hasDocumentTextSelection(): boolean {
  const selection = window.getSelection()
  return Boolean(selection && !selection.isCollapsed && selection.toString())
}

/**
 * Whether a key goes to the canvas rather than to a control in focus: Tab moves through layers
 * only there, and keeps moving focus through the panels everywhere else.
 */
export function isCanvasKey({ target }: KeyboardEvent): boolean {
  if (!(target instanceof HTMLElement) || target instanceof HTMLCanvasElement) return true
  return target === document.body || target === document.documentElement
}

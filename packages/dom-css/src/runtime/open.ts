/** What a page starts with closed: a `<dialog>`, a `<details>` and an element with `popover`. */
export const CLOSED = 'dialog:not([open]), details:not([open]), [popover]:not(dialog, details)'

const isPopover = (element: Element): element is HTMLElement =>
  'showPopover' in element && element.matches('[popover]:not(dialog, details)')

/** Whether an element that can be closed shows what it holds. */
export const isElementOpen = (element: Element): boolean =>
  isPopover(element) ? element.matches(':popover-open') : element.hasAttribute('open')

/** Opens a closed element as its page would, and returns what closes it again. */
export function openElement(element: Element): () => void {
  if (!isPopover(element)) {
    element.setAttribute('open', '')
    return () => element.removeAttribute('open')
  }
  // One of any other kind closes as soon as something else is clicked, or opens.
  const kind = element.getAttribute('popover') ?? ''
  element.setAttribute('popover', 'manual')
  element.showPopover()
  return () => {
    element.hidePopover()
    element.setAttribute('popover', kind)
  }
}

/** Has an element look closed for as long as `read` runs, without closing it. */
export function hideOpened<T>(elements: readonly Element[], read: () => T): T {
  const shown = elements.map((element) => {
    if (!isPopover(element)) {
      element.removeAttribute('open')
      return () => element.setAttribute('open', '')
    }
    // Closing one for real would take the keyboard away from what is typed in it.
    const { style } = element
    const [value, priority] = [
      style.getPropertyValue('display'),
      style.getPropertyPriority('display')
    ]
    style.setProperty('display', 'none', 'important')
    return () => style.setProperty('display', value, priority)
  })
  try {
    return read()
  } finally {
    for (const show of shown) show()
  }
}

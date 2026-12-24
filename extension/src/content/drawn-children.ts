/**
 * The nodes a browser draws in an element. A component draws its shadow root, and what the page
 * wrote inside its tag only where a slot takes it: a menu's slot is hidden until the menu opens.
 */
export function drawnChildren(element: Element): Node[] {
  if (element.shadowRoot) return [...element.shadowRoot.childNodes]
  if (element instanceof HTMLSlotElement) {
    const given = element.assignedNodes()
    if (given.length > 0) return given
  }
  return [...element.childNodes]
}

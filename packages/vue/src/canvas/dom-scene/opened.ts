import { hideOpened, isElementOpen, openElement } from '@kalka/dom-css/export'
import { openedElements, type SceneGraph } from '@kalka/scene-graph'

/**
 * Shows the closed dialogs and answers someone works in open, in the documents of the canvas
 * alone: the code of their page goes on saying that they start closed.
 */
export class OpenedOnCanvas {
  /** The elements opened although their code does not say so, by the id of their layer. */
  private readonly opened = new Map<string, { element: Element; close: () => void }>()

  /** Opens and closes what changed since, and returns the layers of those elements. */
  sync(graph: SceneGraph, elementOf: (id: string) => Element | undefined): string[] {
    const changed: string[] = []
    const { owners } = openedElements(graph)
    for (const [id, { element, close }] of this.opened) {
      // A page drawn again has other elements, all as its code says.
      if (owners.has(id) && elementOf(id) === element) continue
      this.opened.delete(id)
      if (elementOf(id) !== element) continue
      close()
      changed.push(id)
    }
    for (const id of owners) {
      const element = elementOf(id)
      // Its attributes are as in its code again once an edit in it is drawn.
      if (!element?.isConnected || isElementOpen(element)) continue
      this.opened.set(id, { element, close: openElement(element) })
      changed.push(id)
    }
    return changed
  }

  /** What `read` finds with the elements inside `root` closed as their code says; null for none. */
  whileClosed<T>(root: Element, read: () => T): T | null {
    const inside = [...this.opened.values()].flatMap(({ element }) =>
      root.contains(element) ? [element] : []
    )
    return inside.length > 0 ? hideOpened(inside, read) : null
  }

  clear(): void {
    this.opened.clear()
  }
}

/** Whether the browser leaves an element out, so that the box it gives says nothing. */
export function isLeftOut(element: Element | undefined): boolean {
  if (!element || element.checkVisibility()) return false
  // One with no box of its own can still show what it holds.
  return element.ownerDocument.defaultView?.getComputedStyle(element).display !== 'contents'
}

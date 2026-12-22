import { openedElements, type SceneGraph } from '@kalka/scene-graph'

/**
 * Shows the closed dialogs and answers someone works in open, in the documents of the canvas
 * alone: the code of their page goes on saying that they start closed.
 */
export class OpenedOnCanvas {
  /** The elements given an `open` they do not have in their code, by the id of their layer. */
  private readonly opened = new Map<string, Element>()

  /** Opens and closes what changed since, and returns the layers of those elements. */
  sync(graph: SceneGraph, elementOf: (id: string) => Element | undefined): string[] {
    const changed: string[] = []
    const { owners } = openedElements(graph)
    for (const [id, element] of this.opened) {
      // A page drawn again has other elements, all as its code says.
      if (owners.has(id) && elementOf(id) === element) continue
      this.opened.delete(id)
      if (elementOf(id) !== element) continue
      element.removeAttribute('open')
      changed.push(id)
    }
    for (const id of owners) {
      const element = elementOf(id)
      if (!element || element.hasAttribute('open')) continue
      element.setAttribute('open', '')
      this.opened.set(id, element)
      changed.push(id)
    }
    return changed
  }

  /** What `read` finds with the elements inside `root` closed as their code says; null for none. */
  whileClosed<T>(root: Element, read: () => T): T | null {
    const inside = [...this.opened.values()].filter((element) => root.contains(element))
    if (inside.length === 0) return null
    for (const element of inside) element.removeAttribute('open')
    try {
      return read()
    } finally {
      for (const element of inside) element.setAttribute('open', '')
    }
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

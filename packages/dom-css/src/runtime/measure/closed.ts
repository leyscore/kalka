import type { DesignElement } from '#dom-css/types'
import { groupBy } from 'es-toolkit'

import { readElementBoxes } from './boxes'

/** Elements that show what is in them once they have an `open` attribute. */
const CLOSED = 'dialog:not([open]), details:not([open])'

type Pair = [DesignElement, Element]

/** What a page keeps in a closed `<dialog>` or `<details>`, apart from what it shows. */
export interface ClosedContent {
  shown: Pair[]
  /** The elements that are only drawn once those around them open, in document order. */
  hidden: Pair[]
  /** The closed elements themselves, a `<details>` being one of `shown`. */
  owners: Pair[]
}

/** The part of a closed `<details>` that shows: its first `<summary>`. */
const isLabel = (element: Element) =>
  element.localName === 'summary' &&
  element.parentElement?.querySelector(':scope > summary') === element

/** Whether only a closed element around it keeps this one from being drawn. */
function closedOwner(rendered: Element): Element | null {
  if (rendered.localName === 'dialog' && rendered.matches(CLOSED)) return rendered
  const parent = rendered.parentElement
  return parent?.localName === 'details' && parent.matches(CLOSED) && !isLabel(rendered)
    ? parent
    : null
}

/** Sorts out what is in closed elements, and marks those the page leaves out for that alone. */
export function closedContent(pairs: readonly Pair[]): ClosedContent {
  const content: ClosedContent = { shown: [], hidden: [], owners: [] }
  const hidden = new Set<Element>()
  for (const pair of pairs) {
    const [element, rendered] = pair
    // A page can well draw a dialog without `open`, by a `display` of its own.
    const owner = rendered.checkVisibility() ? null : closedOwner(rendered)
    if (owner) element.isClosed = true
    const isHidden =
      owner !== null || (rendered.parentElement && hidden.has(rendered.parentElement))
    if (isHidden) hidden.add(rendered)
    ;(isHidden ? content.hidden : content.shown).push(pair)
    if (rendered.matches(CLOSED) && (owner === rendered || rendered.localName === 'details'))
      content.owners.push(pair)
  }
  // Words straight in a `<details>` have no element of their own.
  for (const [element, rendered] of content.owners)
    if (rendered.localName === 'details')
      for (const child of element.children) if (child.type === 'text') child.isClosed = true
  return content
}

/** A closed element while it is open, with what it holds and nothing else shows. */
export interface OpenedElement {
  content: Pair[]
  /** Reads the boxes of its content, where the page's own begin at `origin`. */
  read: (origin: DOMRect) => void
}

/**
 * Opens each closed element by itself, for as long as what it holds is read: one that is open
 * moves whatever comes after it. Their styles and boxes are then as they are once it is opened.
 */
export function* openEach({ shown, hidden, owners }: ClosedContent): Generator<OpenedElement> {
  if (owners.length === 0) return
  const known = new Map([...shown, ...hidden].map(([element, rendered]) => [rendered, element]))
  const closed = new Set(owners.map(([, rendered]) => rendered))
  const byOwner = groupBy(hidden, ([, rendered]) => {
    let around: Element | null = rendered
    while (
      around &&
      (!closed.has(around) || (around === rendered && around.localName !== 'dialog'))
    )
      around = around.parentElement
    return owners.findIndex(([, owner]) => owner === around)
  })
  /** Places a box from the one around it as that was measured, wherever it is now. */
  const originIn = (around: Element | null, origin: DOMRect) => {
    const box = around ? known.get(around)?.layoutBox : undefined
    if (!around || !box) return origin
    const { left, top } = around.getBoundingClientRect()
    return new DOMRect(left - box.x, top - box.y)
  }
  for (const [at, [element, rendered]] of owners.entries()) {
    const content = byOwner[at] ?? []
    const opened = owners.flatMap(([, owner]) => (owner.contains(rendered) ? [owner] : []))
    for (const owner of opened) owner.setAttribute('open', '')
    yield {
      content,
      read: (origin) => {
        const { layoutBox } = element
        if (rendered.localName === 'details' && layoutBox) {
          // Its words are only laid out now, in the box it has while it is closed.
          readElementBoxes(element, rendered, originIn(rendered, origin))
          element.layoutBox = layoutBox
        }
        for (const [inner, drawn] of content)
          readElementBoxes(inner, drawn, originIn(drawn.parentElement, origin))
      }
    }
    for (const owner of opened) owner.removeAttribute('open')
  }
}

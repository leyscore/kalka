import type { Element, Node } from '@xmldom/xmldom'

import { WRITTEN_ELEMENT_ATTR } from '@kalka/scene-graph'

export function isElement(node: Node): node is Element {
  return node.nodeType === node.ELEMENT_NODE
}

/** An element's name without a namespace prefix. */
export function tagOf(element: Element): string {
  return element.localName || element.tagName
}

/** The id a page kept as it was written gives an element; undefined in any other SVG. */
export function elementIdOf(element: Element): number | undefined {
  const id = element.getAttribute(WRITTEN_ELEMENT_ATTR)
  return id ? Number(id) : undefined
}

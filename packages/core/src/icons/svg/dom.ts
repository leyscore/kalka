import type { Element, Node } from '@xmldom/xmldom'

export function isElement(node: Node): node is Element {
  return node.nodeType === node.ELEMENT_NODE
}

/** An element's name without a namespace prefix. */
export function tagOf(element: Element): string {
  return element.localName || element.tagName
}

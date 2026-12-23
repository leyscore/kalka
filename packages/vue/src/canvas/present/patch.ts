/**
 * Brings the page a prototype shows to what it now is, by changing only what differs: what stays
 * keeps playing, holds what someone typed in it, and moves with the page's own transitions.
 */

/** Marks a place in a page that something else draws in, named by its value. */
export const LIVE_ATTR = 'data-live'

const isElement = (node: Node): node is Element => node.nodeType === node.ELEMENT_NODE

function isSame(from: Node, to: Node): boolean {
  if (from.nodeName !== to.nodeName) return false
  if (!isElement(from) || !isElement(to)) return true
  return ['data-layer', LIVE_ATTR].every(
    (name) => from.getAttribute(name) === to.getAttribute(name)
  )
}

/** What someone opened stays open. */
function isKept(element: Element, name: string): boolean {
  return name === 'open' && ['details', 'dialog'].includes(element.localName)
}

function patchAttributes(from: Element, to: Element): void {
  for (const name of from.getAttributeNames())
    if (!to.hasAttribute(name) && !isKept(from, name)) from.removeAttribute(name)
  for (const { name, value } of to.attributes)
    if (from.getAttribute(name) !== value) from.setAttribute(name, value)
}

function placeBefore(at: ChildNode | null, node: ChildNode, parent: Element): void {
  if (at) at.before(node)
  else parent.append(node)
}

function patchChildren(from: Element, to: Element): void {
  // A node that is new leaves `to`, whose own list would then skip the next one.
  const wanted = Array.from(to.childNodes)
  let at = from.firstChild
  for (const child of wanted) {
    let match = at
    while (match && !isSame(match, child)) match = match.nextSibling
    if (!match) {
      placeBefore(at, child, from)
      continue
    }
    if (match === at) at = at.nextSibling
    else placeBefore(at, match, from)
    patchNode(match, child)
  }
  while (at) {
    const next = at.nextSibling
    at.remove()
    at = next
  }
}

/** Makes `from` say what `to` does, and takes from it the nodes that are new. */
export function patchNode(from: Node, to: Node): void {
  if (!isElement(from) || !isElement(to)) {
    if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue
    return
  }
  if (from.hasAttribute(LIVE_ATTR)) return
  patchAttributes(from, to)
  // Setting a sheet's words reads it again, and loses what was settled in it.
  if (from.localName === 'style' && from.textContent === to.textContent) return
  patchChildren(from, to)
}

import type { DesignElement, LayoutBox } from '#dom-css/types'

import { drawnSVG, drawTick, readFieldText, SVG_NAMESPACE } from '../drawn'

function boxOf(rect: DOMRect, origin: DOMRect): LayoutBox {
  return {
    x: rect.left - origin.left,
    y: rect.top - origin.top,
    width: rect.width,
    height: rect.height
  }
}

/**
 * An element's box before its transform: the layer model draws a transformed element at its
 * own size, so a rotated or tilted element keeps its width and sits where its middle shows.
 */
function layoutBoxOf(element: Element, origin: DOMRect): LayoutBox {
  const rect = element.getBoundingClientRect()
  const view = element.ownerDocument.defaultView
  const style = view?.getComputedStyle(element)
  // `rotate`, `scale` and `translate` transform as `transform` does; Tailwind 4 writes them.
  const transformed =
    !!style &&
    [style.transform, style.rotate, style.scale, style.translate].some(
      (value) => value !== 'none' && value !== ''
    )
  const sized = element as Partial<HTMLElement>
  if (!transformed || sized.offsetWidth === undefined || sized.offsetHeight === undefined)
    return boxOf(rect, origin)
  const width = sized.offsetWidth
  const height = sized.offsetHeight
  return {
    x: rect.left + rect.width / 2 - width / 2 - origin.left,
    y: rect.top + rect.height / 2 - height / 2 - origin.top,
    width,
    height
  }
}

function keepsSpaces(node: Node): boolean {
  const parent = node.parentElement
  const whiteSpace = parent && node.ownerDocument?.defaultView?.getComputedStyle(parent).whiteSpace
  return !!whiteSpace && /^(?:pre|pre-wrap|break-spaces)\b/.test(whiteSpace)
}

/** The box a text node's lines take, from a range over it. */
function textBox(node: Node, origin: DOMRect): LayoutBox | undefined {
  const range = node.ownerDocument?.createRange()
  if (!range) return undefined
  range.selectNodeContents(node)
  // The space between it and the words before it is not part of the layer's text.
  const blank = keepsSpaces(node) ? 0 : (node.nodeValue ?? '').search(/\S/)
  if (blank > 0) range.setStart(node, blank)
  const rect = range.getBoundingClientRect()
  if (!(rect.width > 0 || rect.height > 0)) return undefined
  const box = boxOf(rect, origin)
  // A range covers each line's glyph area, which a line height tighter than the font's own
  // overflows; the text layer sets its lines that tight, so it takes the line boxes. A looser
  // line is left to the element around it, which centers the words in its own box.
  const parent = node.parentElement
  const view = node.ownerDocument?.defaultView
  const first = range.getClientRects().item(0)
  const lineHeight =
    parent && view ? Number.parseFloat(view.getComputedStyle(parent).lineHeight) : Number.NaN
  if (!first || !Number.isFinite(lineHeight) || lineHeight <= 0) return box
  const halfLeading = (lineHeight - first.height) / 2
  if (halfLeading > -0.5) return box
  return { ...box, y: box.y - halfLeading, height: box.height + 2 * halfLeading }
}

/**
 * How far into its box a text node's first line starts: text after an inline box on the same
 * line begins mid-line and wraps back to the block's edge, so its box starts left of its words.
 */
function firstLineIndent(node: Node): number | undefined {
  const range = node.ownerDocument?.createRange()
  if (!range) return undefined
  range.selectNodeContents(node)
  const box = range.getBoundingClientRect()
  // From its first word: the space before it is not part of the layer's text.
  const blank = (node.nodeValue ?? '').search(/\S/)
  if (blank > 0) range.setStart(node, blank)
  const lines = range.getClientRects()
  const first = lines.item(0)
  if (!first || lines.length < 2) return undefined
  const indent = first.left - box.left
  return indent >= 1 ? indent : undefined
}

/** Where an element and its own text runs were laid out, and an SVG's drawing. */
export function readElementBoxes(
  designElement: DesignElement,
  domElement: Element,
  origin: DOMRect
) {
  designElement.layoutBox = layoutBoxOf(domElement, origin)
  if (domElement.namespaceURI === SVG_NAMESPACE && domElement.localName === 'svg') {
    const markup = drawnSVG(domElement, designElement.layoutBox)
    if (markup) designElement.drawnSVG = markup
  }
  readFieldText(designElement, domElement)
  drawTick(designElement, domElement)
  // Its text runs, in order, against the rendered element's own text nodes.
  const texts = Array.from(domElement.childNodes).filter((child) => child.nodeType === 3)
  let next = 0
  for (const child of designElement.children) {
    if (child.type !== 'text') continue
    const domText = texts.at(next++)
    if (!domText) continue
    child.layoutBox = textBox(domText, origin)
    const indent = firstLineIndent(domText)
    if (indent === undefined) delete child.firstLineIndent
    else child.firstLineIndent = indent
  }
}

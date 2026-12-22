import type { Element } from '@xmldom/xmldom'

import type { Rect, Size } from '@kalka/scene-graph/primitives'

import { parseSVGDocument, stripXMLProlog } from './document'

function rootOf(markup: string): Element | null {
  return parseSVGDocument(markup)?.documentElement ?? null
}

/** Four numbers with a box to them, or null: a `viewBox` without an area shows nothing. */
function viewBoxOf(root: Element | null): Rect | null {
  const numbers = root
    ?.getAttribute('viewBox')
    ?.trim()
    .split(/[\s,]+/)
    .map(Number)
  if (numbers?.length !== 4 || !numbers.every(Number.isFinite)) return null
  const [x, y, width, height] = numbers
  return width > 0 && height > 0 ? { x, y, width, height } : null
}

/** The root's size in pixels, whatever its unit; null unless it sets both lengths. */
function sizeOf(root: Element | null): Size | null {
  const width = Number.parseFloat(root?.getAttribute('width') ?? '')
  const height = Number.parseFloat(root?.getAttribute('height') ?? '')
  const isSet = (length: number) => length > 0 && Number.isFinite(length)
  return isSet(width) && isSet(height) ? { width, height } : null
}

export function parseSVGViewBox(markup: string): Rect | null {
  return viewBoxOf(rootOf(markup))
}

/** The size an SVG is drawn at: its own, its `viewBox`'s, or `fallback`. */
export function parseSVGSize(markup: string, fallback: Size = { width: 24, height: 24 }): Size {
  const root = rootOf(markup)
  const { width, height } = sizeOf(root) ?? viewBoxOf(root) ?? fallback
  return { width, height }
}

/** The root `<svg>` element's `id`. */
export function svgRootId(markup: string): string | null {
  return rootOf(markup)?.getAttribute('id') || null
}

/** Whether text is an SVG document, such as markup copied from a code editor or Figma's Copy as SVG. */
export function isSVGMarkup(text: string): boolean {
  return /^<svg[\s>]/i.test(stripXMLProlog(text)) && rootOf(text) !== null
}

import type { Element } from '@xmldom/xmldom'

/** The properties a shape or text inherits, by their SVG names, with what they start as. */
const INITIAL = {
  fill: 'currentColor',
  'fill-opacity': '1',
  'fill-rule': 'nonzero',
  stroke: 'none',
  'stroke-dasharray': 'none',
  'stroke-linecap': 'butt',
  'stroke-linejoin': 'miter',
  'stroke-opacity': '1',
  'stroke-width': '1',
  'font-family': '',
  'font-size': '',
  'font-style': 'normal',
  'font-weight': 'normal',
  'letter-spacing': 'normal',
  'text-anchor': 'start',
  'text-decoration': 'none'
}

type StyleName = keyof typeof INITIAL

/** An element's inherited properties, still as the text its SVG has. */
export type SVGStyle = Readonly<Record<StyleName, string>>

export const INITIAL_STYLE: SVGStyle = INITIAL
const STYLE_NAMES = Object.keys(INITIAL) as StyleName[]

/** A property as an element sets it: in its `style`, or else as an attribute. */
export function ownStyle(element: Pick<Element, 'getAttribute'>): (name: string) => string | null {
  const declared = new Map<string, string>()
  for (const declaration of (element.getAttribute('style') ?? '').split(';')) {
    const [name, ...value] = declaration.split(':')
    const text = value.join(':').trim()
    if (name.trim() && text) declared.set(name.trim(), text)
  }
  return (name) => declared.get(name) ?? element.getAttribute(name)
}

export function styleOf(element: Element, inherited: SVGStyle): SVGStyle {
  const own = ownStyle(element)
  const style = { ...inherited }
  for (const name of STYLE_NAMES) style[name] = own(name) ?? style[name]
  return style
}

/** The number text starts with, such as 12 for `12px`; `fallback` when there is none. */
export function numberIn(text: string | null, fallback: number): number {
  const value = Number.parseFloat(text ?? '')
  return Number.isFinite(value) ? value : fallback
}

export function numberOf(
  element: Pick<Element, 'getAttribute'>,
  attribute: string,
  fallback = 0
): number {
  return numberIn(element.getAttribute(attribute), fallback)
}

/** An opacity from 0 to 1, which an SVG can also write as a percentage. */
export function opacityIn(text: string | null): number {
  const share = numberIn(text, Number.NaN) / (text?.trim().endsWith('%') ? 100 : 1)
  return Number.isNaN(share) ? 1 : Math.min(1, Math.max(0, share))
}

/** A fill or stroke as written, or null for `none`. */
export function paintIn(text: string | null): string | null {
  return text?.trim().toLowerCase() === 'none' ? null : text
}

/** The dashes and gaps of a stroke; undefined for a solid one, or lengths that say nothing. */
export function dashesIn(text: string): number[] | undefined {
  const lengths = text
    .trim()
    .split(/[\s,]+/)
    .map((length) => Number.parseFloat(length))
  const isDashed = lengths.every((length) => length >= 0) && lengths.some((length) => length > 0)
  return isDashed ? lengths : undefined
}

import { isEmptyObject, isString } from 'es-toolkit/predicate'

import { parseCSSColor, parseCSSNumber } from '../css'
import type { SceneNode, Stroke } from '../types'
import { pickStyle } from './from-css'
import { outlineStroke, paintColor } from './paint-from-css'
import { strokeColorToCSS } from './to-css'
import {
  type CSSDeclarations,
  declare,
  type FieldCSS,
  type PropertyFamily,
  firstCSSNumber,
  px
} from './types'

const SIDES = [
  ['top', 'borderTopWeight'],
  ['right', 'borderRightWeight'],
  ['bottom', 'borderBottomWeight'],
  ['left', 'borderLeftWeight']
] as const

/** Where an outline sits so it draws a stroke inside, centered on, or outside the edge. */
function outlineOffset(align: Stroke['align'], weight: number): number {
  if (align === 'INSIDE') return -weight
  if (align === 'CENTER') return -weight / 2
  return 0
}

/**
 * A line has no height, so an outline around its box draws nothing. A solid line is a shadow as
 * thick as its stroke, centered on it, which leaves layout alone; a dashed one is a top border.
 */
function writeLineStroke(
  style: CSSDeclarations,
  weight: number,
  borderStyle: string,
  color: string,
  css: FieldCSS
): void {
  if (borderStyle === 'solid') {
    style['box-shadow'] = `0 0 0 ${px(weight / 2)} ${color}`
    return
  }
  style['border-top'] = `${css('strokeWeight', px(weight))} ${borderStyle} ${color}`
}

function writeStroke(style: CSSDeclarations, node: SceneNode, css: FieldCSS): void {
  const [stroke] = node.strokes
  const drawn = strokeColorToCSS(stroke)
  if (!drawn) return
  const color = css('strokes/0/color', drawn)
  const line = node.dashPattern.length > 0 ? 'dashed' : 'solid'
  if (node.type === 'LINE') {
    writeLineStroke(style, stroke.weight, line, color, css)
  } else if (node.independentStrokeWeights) {
    declare(style, { 'border-style': line, 'border-color': color })
    for (const [side, field] of SIDES) style[`border-${side}-width`] = css(field, px(node[field]))
  } else if (node.strokesIncludedInLayout) {
    style.border = `${css('strokeWeight', px(stroke.weight))} solid ${color}`
    if (line === 'dashed') style['border-style'] = line
  } else {
    // An outline takes no room, so it leaves the content where it is.
    style.outline = `${css('strokeWeight', px(stroke.weight))} ${line} ${color}`
    // The stroke's own alignment draws it, as on the canvas; the layer's is for new strokes.
    const offset = outlineOffset(stroke.align, stroke.weight)
    if (offset !== 0) style['outline-offset'] = px(offset)
  }
}

function sideWidth(style: CSSDeclarations, side: string): number | null {
  return firstCSSNumber(style, `border-${side}-width`)
}

/** What `border-<part>` says, or a side that says it for itself: first one that draws a line. */
function borderPart(style: CSSDeclarations, part: 'color' | 'style'): string | undefined {
  const drawn = SIDES.filter(([side]) => (sideWidth(style, side) ?? 0) > 0)
  const sides = [...drawn, ...SIDES].map(([side]) => `border-${side}-${part}`)
  return [`border-${part}`, ...sides].map((property) => pickStyle(style, property)).find(isString)
}

/** The width that a border has all around, or else that of its thickest side. */
function borderWidth(style: CSSDeclarations): number {
  const widths = SIDES.map(([side]) => sideWidth(style, side) ?? -Infinity)
  return firstCSSNumber(style, 'border-width') ?? Math.max(...widths)
}

/** The dashes and gaps that browsers draw a line style with, for this width. */
function dashes(line: string | undefined, width: number): number[] {
  if (line === 'dashed') return [width * 3, width * 2]
  return line === 'dotted' ? [width, width] : []
}

/** A CSS border as a stroke. It takes room in the layout, and still does as a stroke. */
function readBorder(style: CSSDeclarations, node: SceneNode): boolean {
  const color = parseCSSColor(borderPart(style, 'color'))
  const weight = borderWidth(style)
  if (!color || weight <= 0) return false
  const border: Stroke = {
    type: 'SOLID',
    ...paintColor(color),
    weight,
    visible: true,
    align: 'INSIDE'
  }
  const dashPattern = dashes(borderPart(style, 'style'), weight)
  if (dashPattern.length > 0) {
    border.dashPattern = dashPattern
    node.dashPattern = dashPattern
  }
  node.strokes = [border]
  node.strokeWeight = weight
  node.strokeAlign = 'INSIDE'
  node.strokesIncludedInLayout = true
  for (const [side, field] of SIDES) node[field] = sideWidth(style, side) ?? weight
  node.independentStrokeWeights = SIDES.some(([, field]) => node[field] !== weight)
  return true
}

function readStroke(style: CSSDeclarations, node: SceneNode): void {
  if (readBorder(style, node)) return
  // An outline draws a stroke that takes no room, as auto layout strokes do by default.
  const outline = outlineStroke(style)
  if (!outline) return
  node.strokes = [outline.stroke]
  node.strokeWeight = outline.stroke.weight
  node.strokeAlign = outline.stroke.align
  node.strokesIncludedInLayout = false
  if (outline.dashed) node.dashPattern = dashes('dashed', outline.stroke.weight)
}

const NO_LINE = /^(?:none|hidden)\b/

/** The width a `border` or `border-left` shorthand gives; undefined where it cannot be told. */
function shorthandWidth(value: string): number | undefined {
  if (/(?:^|\s)(?:none|hidden|0)(?:\s|$)/.test(value)) return 0
  const width = /(?:^|\s)(\d*\.?\d+)px(?:\s|$)/.exec(value)?.[1]
  return width === undefined ? undefined : Number(width)
}

/**
 * How wide a layer's own CSS, which wins over its fields, makes its border on a side; undefined
 * where that CSS says nothing of it. `isOutdone` when the fields give each side its width: they
 * are written after a shorthand, and win over it.
 */
function ownBorderWidth(
  style: CSSDeclarations,
  side: string,
  isOutdone: boolean
): number | undefined {
  let width: number | undefined
  let isDrawn = true
  for (const [property, value] of Object.entries(style)) {
    if (property === 'border' || property === `border-${side}`) {
      if (isOutdone) continue
      width = shorthandWidth(value)
      isDrawn = true
    } else if (property === `border-${side}-width`) width = parseCSSNumber(value) ?? width
    else if (property === `border-${side}-style`) isDrawn = !NO_LINE.test(value)
  }
  return isDrawn ? width : 0
}

/**
 * How wide the CSS border of a layer is on a side, as `writeStroke` draws it: none when an outline
 * draws the stroke. CSS counts insets from inside it, layers count places from their parent's corner.
 */
export function borderInset(node: SceneNode, side: (typeof SIDES)[number][0]): number {
  const [stroke] = node.strokes
  const isDrawn = node.type !== 'LINE' && Boolean(strokeColorToCSS(stroke))
  const hasOwnSides = isDrawn && node.independentStrokeWeights
  const own = isEmptyObject(node.style) ? undefined : ownBorderWidth(node.style, side, hasOwnSides)
  if (own !== undefined) return own
  if (!isDrawn) return 0
  if (!hasOwnSides) return node.strokesIncludedInLayout ? stroke.weight : 0
  const field = SIDES.find(([name]) => name === side)?.[1]
  return field ? node[field] : 0
}

/** A layer's size inside its border, which CSS places and sizes what is in it from. */
export function sizeInsideBorder(node: SceneNode, size: 'width' | 'height'): number {
  return size === 'width'
    ? node.width - borderInset(node, 'left') - borderInset(node, 'right')
    : node.height - borderInset(node, 'top') - borderInset(node, 'bottom')
}

/** Strokes are borders when they take room in the layout, outlines when they do not. */
export const stroke: PropertyFamily = {
  name: 'stroke',
  fields: [
    'strokes',
    'strokeWeight',
    'strokeAlign',
    'strokesIncludedInLayout',
    'dashPattern',
    'type',
    'independentStrokeWeights',
    'borderTopWeight',
    'borderRightWeight',
    'borderBottomWeight',
    'borderLeftWeight'
  ],
  properties: [
    'border',
    'border-top',
    'border-style',
    'border-color',
    'border-width',
    ...SIDES.flatMap(([side]) => [
      `border-${side}-width`,
      `border-${side}-color`,
      `border-${side}-style`
    ]),
    'outline',
    'outline-offset'
  ],
  write: (style, node, { css }) => writeStroke(style, node, css),
  read: readStroke
}

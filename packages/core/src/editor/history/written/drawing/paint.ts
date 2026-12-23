import { isEqual, pick } from 'es-toolkit'

import type { HTMLSource } from '@kalka/engine'
import type { Fill, SceneGraph, SceneNode } from '@kalka/scene-graph'
import { colorToHex } from '@kalka/scene-graph/color'
import { isGradientFill } from '@kalka/scene-graph/gradient'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'

import { SVGDrawing } from '#core/io/formats/svg/drawing'
import type { SVGNode } from '#core/io/formats/svg/node'
import { gradientServer } from '#core/io/formats/svg/paint/gradient'

import type { DrawingCode } from './code'
import { isSamePlace } from './place'
import { addGradient, writeGradient, type PageReferences } from './servers'

/** The SVG in the code, the page it is in, and the document whose layers it is. */
export interface DrawingTarget {
  code: DrawingCode
  source: HTMLSource
  graph: SceneGraph
  references: PageReferences
}

/** The paint on top, the only one a shape in an SVG takes. */
const shown = <Paint extends Fill>(paints: readonly Paint[]) =>
  paints.findLast((paint) => paint.visible)

const percent = (value: number) => Math.round(value * 1000) / 1000

/** Writes a number that is 1 unless said, which goes without saying where nothing around does. */
function writeShare(code: DrawingCode, id: number, name: string, value: number): void {
  const isSaid = value !== 1 || !code.says(id, name)
  code.present(id, name, isSaid ? String(percent(value)) : null)
}

/** How a style names what fills words of a text: a pattern, or a gradient that this adds. */
export function paintWith(target: DrawingTarget, layer: SceneNode, fill: Fill): string | null {
  if (fill.type === 'PATTERN' && fill.patternElement) return `url(#${fill.patternElement})`
  const drawing = new SVGDrawing(target.graph, () => null, { colorSpace: 'srgb' })
  const gradient = isGradientFill(fill.type) ? gradientServer(fill, layer, drawing) : null
  return gradient && addGradient(target, gradient)
}

const gradientIn = (fill: Fill) =>
  pick(fill, ['type', 'gradientStops', 'gradientTransform', 'gradientSpread', 'gradientFocus'])

/**
 * The gradient a layer is painted with as its element is: `place` is where a square of one unit
 * lands to be the layer, which a skewed shape does not fill as its element does its own box.
 */
function gradientFor(
  { code, graph }: DrawingTarget,
  id: number,
  layer: SceneNode,
  fill: Fill,
  place: Mat3 | null
): SVGNode | null {
  const drawing = new SVGDrawing(graph, () => null, { colorSpace: 'srgb' })
  // Its opacity is written on the element, which has the same for any paint.
  const paint = { ...fill, opacity: 1 }
  const { gradientTransform } = fill
  const box = code.bounds(id)
  const toLayer = place && Matrix.invert(place)
  if (!box || !toLayer || !gradientTransform) return gradientServer(paint, layer, drawing)
  const own = Matrix.multiply(toLayer, code.around(id), code.ownMatrix(id))
  // A line has no box that a gradient could take shares of.
  const isFlat = box.width === 0 || box.height === 0
  const units = isFlat
    ? own
    : Matrix.multiply(own, Matrix.translated(box.x, box.y), Matrix.scaled(box.width, box.height))
  const isFilled = isSamePlace(units, Matrix.identity())
  const { m00, m01, m02, m10, m11, m12 } = gradientTransform
  const [a, c, e, b, d, f] = Matrix.multiply([m00, m01, m02, m10, m11, m12, 0, 0, 1], units)
  const inOwn = { m00: a, m01: c, m02: e, m10: b, m11: d, m12: f }
  const seen = isFilled ? paint : { ...paint, gradientTransform: inOwn }
  const server = gradientServer(seen, layer, drawing)
  if (!server || !isFlat) return server
  return { ...server, attrs: { ...server.attrs, gradientUnits: 'userSpaceOnUse' } }
}

/** The `<pattern>` that a fill repeats, if it repeats one. */
const patternIn = (fill: Fill | undefined) =>
  fill?.type === 'PATTERN' ? fill.patternElement : undefined

function writeColor(
  target: DrawingTarget,
  id: number,
  name: 'fill' | 'stroke',
  layer: SceneNode,
  { was, now }: { was: Fill | undefined; now: Fill | undefined },
  place: Mat3 | null
): void {
  const { code } = target
  if (isEqual(was, now)) return
  if (!now) {
    code.present(id, name, 'none')
    return
  }
  let opacity = now.opacity
  if (isGradientFill(now.type)) {
    if (!was || !isEqual(gradientIn(was), gradientIn(now))) {
      const gradient = gradientFor(target, id, layer, now, place)
      if (gradient) writeGradient(target, id, name, { was, now, gradient })
    }
  } else if (now.type === 'PATTERN') {
    if (!now.patternElement) return
    if (patternIn(was) !== now.patternElement) code.present(id, name, `url(#${now.patternElement})`)
  } else if (now.type !== 'SOLID') return
  else if (was?.type !== 'SOLID' || !isEqual(was.color, now.color)) {
    code.present(id, name, colorToHex(now.color))
    opacity *= now.color.a
  }
  const share = `${name}-opacity`
  // A paint that was hidden or missing can have left its share.
  const isLeft = !was && code.says(id, share)
  if (isLeft || opacity !== (was?.opacity ?? 1)) writeShare(code, id, share, opacity)
}

const CAPS: Readonly<Record<string, string>> = { ROUND: 'round', SQUARE: 'square' }
const JOINS: Readonly<Record<string, string>> = { ROUND: 'round', BEVEL: 'bevel' }

/** A field that a layer has beside its stroke, of the two the one that was changed. */
function changed<Value>(was: [Value, Value], now: [Value, Value]): Value | undefined {
  const at = now.findIndex((value, index) => value !== was[index])
  return now[at]
}

function writeLine(
  { code }: DrawingTarget,
  id: number,
  was: SceneNode,
  now: SceneNode,
  scale: number
): void {
  const from = shown(was.strokes)
  const to = shown(now.strokes)
  if (!to) return
  const own = code.scaleIn(id)
  const width = code.round(to.weight / own)
  if (!from || code.round(from.weight / scale) !== width)
    code.present(id, 'stroke-width', String(width))
  const cap = changed([was.strokeCap, from?.cap], [now.strokeCap, to.cap])
  if (cap !== undefined) code.present(id, 'stroke-linecap', CAPS[cap] ?? 'butt')
  const join = changed([was.strokeJoin, from?.join], [now.strokeJoin, to.join])
  if (join !== undefined) code.present(id, 'stroke-linejoin', JOINS[join] ?? 'miter')
  const lengths = (pixels: readonly number[] | undefined, by: number) =>
    (pixels ?? []).map((length) => code.round(length / by)).join(' ')
  const dashes = lengths(to.dashPattern, own)
  if (lengths(from?.dashPattern, scale) !== dashes)
    code.present(id, 'stroke-dasharray', dashes || 'none')
}

/**
 * Writes how a shape, a group or a text of an SVG is painted. `scale` is how many pixels of the
 * layer `was` a length written in the element was, and `place` where a square of one unit lands
 * to be the layer, null for a text.
 */
export function writePaint(
  target: DrawingTarget,
  id: number,
  was: SceneNode,
  now: SceneNode,
  { scale, place }: { scale: number; place: Mat3 | null }
): void {
  const { code } = target
  writeColor(target, id, 'fill', now, { was: shown(was.fills), now: shown(now.fills) }, place)
  const strokes = { was: shown(was.strokes), now: shown(now.strokes) }
  writeColor(target, id, 'stroke', now, strokes, place)
  writeLine(target, id, was, now, scale)
  if (was.opacity !== now.opacity) writeShare(code, id, 'opacity', now.opacity)
  if (was.visible !== now.visible) code.present(id, 'display', now.visible ? null : 'none')
  if (was.cornerRadius !== now.cornerRadius && code.tag(id) === 'rect') {
    code.write(id, 'rx', now.cornerRadius / code.scaleIn(id) || null)
    if (code.says(id, 'ry')) code.write(id, 'ry', null)
  }
}

import type { Paint } from '@kalka/kiwi/fig/codec'
import { guidToString, stringToGuid } from '@kalka/kiwi/fig/guid'
import type { BlendMode, Fill, Stroke, StrokeCap, StrokeJoin } from '@kalka/scene-graph'
import type { Color, Matrix } from '@kalka/scene-graph/primitives'

import { safeColor, sceneColor } from './color'
import { readImage, writeImage } from './image'

/** What pattern and noise paints set, under the same name and with the same words on both sides. */
const SHARED_SETTINGS = [
  'scale',
  'spacing',
  'patternSpacing',
  'patternTileType',
  'verticalAlignment',
  'horizontalAlignment',
  'noiseType',
  'noiseSize'
] as const

function copySettings(from: Fill | Paint, to: Fill | Paint): void {
  for (const name of SHARED_SETTINGS) {
    const setting = from[name]
    if (setting) Object.assign(to, { [name]: setting })
  }
  // A density of 0 is one: nothing of the noise shows.
  if (from.density !== undefined) to.density = from.density
}

export function fillToKiwiPaint(fill: Fill): Paint {
  const { type, opacity, visible, blendMode = 'NORMAL', sourceNodeId, customEffectId } = fill
  // Figma has no tile for a pattern that only an SVG of a page draws.
  const isShown = visible && !(type === 'PATTERN' && fill.patternElement)
  const paint: Paint = { type, color: safeColor(fill.color), opacity, visible: isShown, blendMode }
  if (fill.gradientStops)
    paint.stops = fill.gradientStops.map(({ color, position }) => ({
      color: safeColor(color),
      position
    }))
  const transform = fill.imageTransform ?? fill.gradientTransform
  if (transform) paint.transform = transform
  writeImage(fill, paint)
  copySettings(fill, paint)
  if (sourceNodeId) paint.sourceNodeId = stringToGuid(sourceNodeId)
  if (customEffectId) paint.customEffectId = { guid: stringToGuid(customEffectId) }
  return paint
}

type ColorAlias = NonNullable<NonNullable<NonNullable<Paint['colorVar']>['value']>['alias']>
type ColorResolver = (alias: ColorAlias) => Color | null

let colorOfVariable: ColorResolver | null = null

/** Sets how paints bound to a variable find its color while a document is being read. */
export function setVariableColorResolver(resolver: ColorResolver | null): void {
  colorOfVariable = resolver
}

/**
 * A paint's color and opacity. The color of the variable it is bound to wins over the copy the
 * paint keeps, whose own alpha stays; the variable's is the paint's opacity unless it has one.
 */
function shownColor({ color, colorVar, opacity }: Paint): Pick<Fill, 'color' | 'opacity'> {
  const alias = colorVar?.value?.alias
  const bound = alias && colorOfVariable?.(alias)
  if (!bound) return { color: sceneColor(color), opacity: opacity ?? 1 }
  return { color: { ...bound, a: color?.a ?? 1 }, opacity: opacity ?? bound.a }
}

function matrixOf({ m00, m01, m02, m10, m11, m12 }: Matrix): Matrix {
  return { m00, m01, m02, m10, m11, m12 }
}

/** A record's paint as a layer has it, for a fill or for what a stroke is painted with. */
function readPaint(paint: Paint): Fill {
  const { type, stops, transform, visible = true, sourceNodeId, customEffectId } = paint
  const blendMode = (paint.blendMode ?? 'NORMAL') as BlendMode
  const fill: Fill = { type, ...shownColor(paint), visible, blendMode }
  if (type.startsWith('GRADIENT') && stops) {
    fill.gradientStops = stops.map(({ color, position }) => ({
      color: sceneColor(color),
      position
    }))
    if (transform) fill.gradientTransform = matrixOf(transform)
  }
  readImage(paint, fill)
  if (fill.imageScaleMode && transform) fill.imageTransform = matrixOf(transform)
  copySettings(paint, fill)
  if (sourceNodeId) fill.sourceNodeId = guidToString(sourceNodeId)
  if (customEffectId?.guid) fill.customEffectId = guidToString(customEffectId.guid)
  return fill
}

export function convertFills(paints: Paint[] = []): Fill[] {
  return paints.map(readPaint)
}

/** The side of the outline a stroke is on. Records leave out the usual one, the center. */
export function convertStrokeAlign(align?: string): Stroke['align'] {
  return align === 'INSIDE' || align === 'OUTSIDE' ? align : 'CENTER'
}

/** A layer's strokes: records hold their paints, and what they share once for the layer. */
export function convertStrokes(
  paints: Paint[] = [],
  weight = 1,
  align?: string,
  cap: StrokeCap = 'NONE',
  join: StrokeJoin = 'MITER',
  dashPattern: number[] = []
): Stroke[] {
  const shared = { weight, align: convertStrokeAlign(align), cap, join }
  return paints.map((paint) => ({
    ...readPaint(paint),
    ...shared,
    dashPattern: [...dashPattern]
  }))
}

import * as v from 'valibot'

import type { BlendMode, Fill, GradientTransform } from '@kalka/scene-graph'
import { colorToFill } from '@kalka/scene-graph/color'
import { TRANSPARENT } from '@kalka/scene-graph/constants'
import { IDENTITY_GRADIENT_TRANSFORM } from '@kalka/scene-graph/gradient'

import { parseScriptInput } from '../validation'
import { readColor, type ColorInput } from './color'

export type PaintColor = ColorInput
export type PaintStop =
  | readonly [color: PaintColor, position: number]
  | { color: PaintColor; position: number }

export interface SolidPaintOptions {
  blendMode?: BlendMode
  opacity?: number
  visible?: boolean
}

export interface GradientPaintOptions extends SolidPaintOptions {
  /** Maps the layer's unit square onto gradient space, as in Figma. */
  transform?: GradientTransform
}

export type GradientType = Extract<Fill['type'], `GRADIENT_${string}`>

export const isGradient = (type: Fill['type']): type is GradientType => type.startsWith('GRADIENT_')

/** The helper that makes a gradient: `linearGradient` for `GRADIENT_LINEAR`. */
export const gradientHelperName = (type: GradientType) =>
  `${type.slice('GRADIENT_'.length).toLowerCase()}Gradient`

const channel = v.number()
const stopColor = v.union([
  v.string(),
  v.object({ r: channel, g: channel, b: channel, a: channel })
])
const gradientStop = v.union(
  [
    v.pipe(
      v.tuple([stopColor, v.number()]),
      v.transform(([color, position]) => ({ color, position }))
    ),
    v.object({ color: stopColor, position: v.number() })
  ],
  ({ received }) => `Expected [color, position] or { color, position } but received ${received}`
)
const gradientStops = v.array(gradientStop)

export function solid(color: PaintColor, options: SolidPaintOptions = {}): Fill {
  const paint = colorToFill(color)
  const { blendMode, opacity, visible } = options
  return { ...paint, opacity: opacity ?? paint.opacity, visible: visible ?? true, blendMode }
}

export function gradient(
  type: GradientType,
  stops: PaintStop[],
  options: GradientPaintOptions = {}
): Fill {
  // Scripts guess at the shape of the stops, so the error shows one that works.
  const heading = `${gradientHelperName(type)}() expects an array of stops, such as [['#3b82f6', 0], ['#8b5cf6', 1]]`
  const { blendMode, opacity, transform, visible } = options
  return {
    type,
    color: { ...TRANSPARENT },
    opacity: opacity ?? 1,
    visible: visible ?? true,
    blendMode,
    gradientStops: parseScriptInput(heading, gradientStops, stops).map((stop) => ({
      color: readColor(stop.color),
      position: stop.position
    })),
    gradientTransform: transform ?? { ...IDENTITY_GRADIENT_TRANSFORM }
  }
}

const gradientOf =
  (type: GradientType) =>
  (stops: PaintStop[], options?: GradientPaintOptions): Fill =>
    gradient(type, stops, options)

export const linearGradient = gradientOf('GRADIENT_LINEAR')
export const radialGradient = gradientOf('GRADIENT_RADIAL')
export const angularGradient = gradientOf('GRADIENT_ANGULAR')
export const diamondGradient = gradientOf('GRADIENT_DIAMOND')

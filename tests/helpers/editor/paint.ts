import type { Color, Fill, GradientTransform, Stroke } from '@kalka/scene-graph'

type Channels = [r: number, g: number, b: number]

const opaque = ([r, g, b]: Channels): Color => ({ r, g, b, a: 1 })

/** For paints whose color comes from elsewhere: an image, a gradient. */
const BLACK = opaque([0, 0, 0])

/** An opaque, visible solid paint. */
export function solidPaint(...color: Channels): Fill {
  return { type: 'SOLID', color: opaque(color), opacity: 1, visible: true }
}

type GradientKind = Extract<Fill['type'], `GRADIENT_${string}`>

/** Goes from left to right over the whole layer. */
const ACROSS: GradientTransform = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }

/** A gradient through these colors, evenly spread unless a color says where it stands. */
export function gradientPaint(
  type: GradientKind,
  ...stops: (Channels | [...Channels, position: number])[]
): Fill {
  const gradientStops = stops.map(([r, g, b, position], index) => ({
    color: opaque([r, g, b]),
    position: position ?? index / (stops.length - 1)
  }))
  const gradientTransform = ACROSS
  return { type, color: BLACK, opacity: 1, visible: true, gradientStops, gradientTransform }
}

/** A stored image as a paint. */
export function imagePaint(imageHash: string, imageScaleMode: Fill['imageScaleMode']): Fill {
  return { type: 'IMAGE', color: BLACK, opacity: 1, visible: true, imageHash, imageScaleMode }
}

/** A stroke drawn with a paint, astride the edge unless told otherwise. */
export function strokeWith(
  paint: Fill,
  weight: number,
  details: Partial<Omit<Stroke, 'weight'>> = {}
): Stroke {
  return { ...paint, weight, align: 'CENTER', ...details }
}

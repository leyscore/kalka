import type { Fill, GradientStop, GradientTransform, SceneNode } from '@kalka/scene-graph'
import {
  applyGradientTransform,
  gradientColorAt,
  invertGradientTransform,
  isIdentityGradientTransform
} from '@kalka/scene-graph/gradient'

import type { SVGDrawing } from '#core/io/formats/svg/drawing'
import { svg, type SVGAttrs, type SVGNode } from '#core/io/formats/svg/node'
import { round } from '#core/io/formats/svg/paths'

/** Gradient space is a unit square; its coordinates need more than a pixel's two decimals. */
const UNIT_DECIMALS = 6
const unit = (value: number) => round(value, UNIT_DECIMALS)

/** The point every gradient but a linear one spreads from, in gradient space. */
const CENTRE = 0.5

const fromCentre = (dx: number, dy: number) => `${unit(CENTRE + dx)} ${unit(CENTRE + dy)}`

/** The layer's size, at least a pixel: a line has no height, and dividing by it has no meaning. */
function paintedSize(node: SceneNode) {
  return { width: Math.max(1, node.width), height: Math.max(1, node.height) }
}

function matrix({ m00, m01, m02, m10, m11, m12 }: GradientTransform): string {
  return `matrix(${[m00, m10, m01, m11, m02, m12].map(unit).join(' ')})`
}

/** `toLayer`, which lands on the layer's unit box, scaled to land on its pixels. */
function inPixels(toLayer: GradientTransform, node: SceneNode): GradientTransform {
  const { width, height } = paintedSize(node)
  return {
    m00: toLayer.m00 * width,
    m01: toLayer.m01 * width,
    m02: toLayer.m02 * width,
    m10: toLayer.m10 * height,
    m11: toLayer.m11 * height,
    m12: toLayer.m12 * height
  }
}

/** The stops of a paint of this opacity, each as an opaque color and how much of it shows. */
function stopElements(
  stops: readonly GradientStop[],
  opacity: number,
  drawing: SVGDrawing
): SVGNode[] {
  return stops.map(({ color, position }) => {
    const alpha = color.a * opacity
    return svg('stop', {
      offset: `${round(position * 100)}%`,
      'stop-color': drawing.color({ ...color, a: 1 }),
      'stop-opacity': alpha < 1 ? round(alpha) : undefined
    })
  })
}

/**
 * How far from the centre of gradient space a paint must reach to cover the layer and `margin`
 * pixels around it, measured along gradient space's axes.
 */
function reachOf(transform: GradientTransform, node: SceneNode, margin: number): number {
  const { width, height } = paintedSize(node)
  let reach = CENTRE
  for (const x of [-margin, node.width + margin]) {
    for (const y of [-margin, node.height + margin]) {
      const corner = applyGradientTransform(transform, { x: x / width, y: y / height })
      reach = Math.max(reach, Math.abs(corner.x - CENTRE), Math.abs(corner.y - CENTRE))
    }
  }
  return reach * 1.05
}

/** How many wedges an angular gradient is drawn with: enough that no band shows. */
const ANGULAR_WEDGES = 256

/**
 * An angular gradient as wedges of color around the centre, starting along +x and turning
 * clockwise. Each overlaps the next a little so no seam shows between them.
 */
function angularWedges(
  stops: readonly GradientStop[],
  reach: number,
  drawing: SVGDrawing
): SVGNode[] {
  const radius = reach * Math.SQRT2
  const turn = 2 * Math.PI
  const step = turn / ANGULAR_WEDGES
  const rim = (angle: number) => fromCentre(radius * Math.cos(angle), radius * Math.sin(angle))
  const wedges: SVGNode[] = []
  for (let index = 0; index < ANGULAR_WEDGES; index++) {
    const from = index * step
    const to = index === ANGULAR_WEDGES - 1 ? turn : from + step * 1.5
    const color = gradientColorAt(stops, (index + 0.5) / ANGULAR_WEDGES)
    wedges.push(svg('path', { d: `M0.5 0.5L${rim(from)}L${rim(to)}Z`, fill: drawing.color(color) }))
  }
  return wedges
}

/** The quadrants of gradient space around its centre, clockwise from the bottom right one. */
const QUADRANTS = [
  [1, 1],
  [-1, 1],
  [-1, -1],
  [1, -1]
] as const

/**
 * A diamond gradient as four quadrants, each a linear gradient running from the centre to its
 * corner: the distance a diamond measures is linear inside each quadrant.
 */
function diamondQuadrants(stops: SVGNode[], reach: number, id: string): SVGNode[] {
  const quadrants = QUADRANTS.map(([sx, sy], index) => {
    const gradient = {
      id: `${id}q${index}`,
      x1: CENTRE,
      y1: CENTRE,
      x2: CENTRE + sx * 0.25,
      y2: CENTRE + sy * 0.25,
      gradientUnits: 'userSpaceOnUse'
    }
    const x = sx * reach
    const y = sy * reach
    const square = `M0.5 0.5L${fromCentre(x, 0)}L${fromCentre(x, y)}L${fromCentre(0, y)}Z`
    return {
      def: svg('linearGradient', gradient, ...stops),
      shape: svg('path', { d: square, fill: `url(#${gradient.id})` })
    }
  })
  return [
    svg('defs', {}, ...quadrants.map(({ def }) => def)),
    ...quadrants.map(({ shape }) => shape)
  ]
}

/**
 * Angular and diamond gradients, which SVG has no gradient for, as a pattern drawn in gradient
 * space and mapped onto the layer, so fills and strokes both paint with it.
 */
function drawnGradient(
  fill: Fill,
  transform: GradientTransform,
  node: SceneNode,
  margin: number,
  drawing: SVGDrawing
): SVGNode | null {
  const stops = fill.gradientStops ?? []
  if (stops.length === 0) return null
  const id = drawing.nextId('grad')
  // One tile covers the layer and its margin.
  const pad = margin + 1
  const { width, height } = paintedSize(node)
  const tile = {
    x: round(-pad),
    y: round(-pad),
    width: round(width + pad * 2),
    height: round(height + pad * 2)
  }
  const reach = reachOf(transform, node, pad)
  const content =
    fill.type === 'GRADIENT_ANGULAR'
      ? angularWedges(stops, reach, drawing)
      : diamondQuadrants(stopElements(stops, 1, drawing), reach, id)
  const opacity = fill.opacity < 1 ? round(fill.opacity) : undefined
  // A pattern draws from its tile's corner, so the drawing moves back by as much.
  const back = `translate(${round(pad)} ${round(pad)})`
  const toPixels = matrix(inPixels(invertGradientTransform(transform), node))
  return svg(
    'pattern',
    { id, patternUnits: 'userSpaceOnUse', ...tile },
    svg('g', { transform: `${back} ${toPixels}`, opacity }, ...content)
  )
}

/** Where linear and radial gradients run in gradient space, by the element that draws each. */
const NATIVE_GRADIENTS: Partial<Record<Fill['type'], { tag: string; line: SVGAttrs }>> = {
  GRADIENT_LINEAR: { tag: 'linearGradient', line: { x1: 0, y1: 0.5, x2: 1, y2: 0.5 } },
  GRADIENT_RADIAL: { tag: 'radialGradient', line: { cx: 0.5, cy: 0.5, r: 0.5 } }
}

const SPREADS = { PAD: undefined, REPEAT: 'repeat', REFLECT: 'reflect' } as const

/** What only an SVG says of a gradient: what is past its ends, and where a circle starts. */
function svgOnly({ type, gradientSpread = 'PAD', gradientFocus }: Fill): SVGAttrs {
  const spreadMethod = SPREADS[gradientSpread]
  if (type !== 'GRADIENT_RADIAL' || !gradientFocus) return { spreadMethod }
  const { x, y, radius } = gradientFocus
  const isCentred = unit(x) === CENTRE && unit(y) === CENTRE
  return {
    spreadMethod,
    ...(!isCentred && { fx: unit(x), fy: unit(y) }),
    ...(radius > 0 && { fr: unit(radius) })
  }
}

/** Maps gradient space onto the bounding box of the shape painted, as fills are. */
function onBoundingBox(toLayer: GradientTransform): SVGAttrs {
  return {
    gradientUnits: 'objectBoundingBox',
    gradientTransform: isIdentityGradientTransform(toLayer) ? undefined : matrix(toLayer)
  }
}

/** Maps gradient space onto the layer's own box, whatever the shape painted covers of it. */
function onLayer(toLayer: GradientTransform, node: SceneNode): SVGAttrs {
  return {
    gradientUnits: 'userSpaceOnUse',
    gradientTransform: matrix(inPixels(toLayer, node))
  }
}

/**
 * A gradient's paint server, or null for a gradient without stops or a place to run. With
 * `strokeReach`, it is laid on the layer's box and drawn that many pixels past it: a stroke
 * reaches outside the layer, and a line's bounding box has no area for a paint to fill.
 */
export function gradientServer(
  fill: Fill,
  node: SceneNode,
  drawing: SVGDrawing,
  strokeReach?: number
): SVGNode | null {
  const { gradientStops: stops, gradientTransform: transform } = fill
  if (!stops || !transform) return null
  const native = NATIVE_GRADIENTS[fill.type]
  if (!native) return drawnGradient(fill, transform, node, strokeReach ?? 0, drawing)
  const id = drawing.nextId('grad')
  const toLayer = invertGradientTransform(transform)
  const units = strokeReach === undefined ? onBoundingBox(toLayer) : onLayer(toLayer, node)
  return svg(
    native.tag,
    { id, ...native.line, ...units, ...svgOnly(fill) },
    ...stopElements(stops, fill.opacity, drawing)
  )
}

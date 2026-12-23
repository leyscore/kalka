/**
 * SVG gradients as gradient fills. Tools that trace images draw shaded areas with them, and those
 * would turn black without one. A gradient is kept as three points in its own units, which go
 * through the same transforms as the path it fills, then into the box around that path.
 */
import type { Fill, GradientStop, SceneNode } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'
import {
  ellipticalGradientTransform,
  linearGradientTransformFromAxes
} from '@kalka/scene-graph/gradient'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'
import type { Rect, Size, Vector } from '@kalka/scene-graph/primitives'

import { opacityIn, ownStyle } from '#core/icons/svg/style'
import { parseSVGDocument } from '#core/io/formats/svg/document'

import { transformSVGPoint } from './transform'

interface SVGGradient {
  type: 'GRADIENT_LINEAR' | 'GRADIENT_RADIAL'
  /** Whether its points are fractions of the box it fills, rather than SVG coordinates. */
  isRelativeToBox: boolean
  transform: string | null
  stops: GradientStop[]
  /**
   * For a line, its start, its end and a step as long square to it, since that is how its bands
   * run in its own units. For a circle, its center and where its two radii end.
   */
  points: [Vector, Vector, Vector]
}

export interface SVGGradients {
  byId: ReadonlyMap<string, SVGGradient>
  /** The ids of all that a paint can name, patterns too. */
  servers: ReadonlySet<string>
}

/** The part of an XML element that gradients are read from. */
interface MarkupElement {
  getAttribute(name: string): string | null
  getElementsByTagName(name: string): ArrayLike<MarkupElement>
}

/** A gradient with all it takes from those its `href` leads to, up to one that it already is. */
function withTemplates(
  gradient: MarkupElement,
  byId: ReadonlyMap<string | null, MarkupElement>
): MarkupElement {
  const chain = new Set<MarkupElement>()
  let next: MarkupElement | undefined = gradient
  while (next && !chain.has(next)) {
    chain.add(next)
    const href: string | null = next.getAttribute('href') ?? next.getAttribute('xlink:href')
    next = href?.trim().startsWith('#') ? byId.get(href.trim().slice(1)) : undefined
  }
  const sources = [...chain]
  return {
    getAttribute: (name) =>
      sources.map((source) => source.getAttribute(name)).find((value) => value !== null) ?? null,
    getElementsByTagName: (name) =>
      sources.map((source) => source.getElementsByTagName(name)).find(({ length }) => length > 0) ??
      []
  }
}

/** A number, a share of `whole` when it is a percentage, or `fallback` for anything else. */
function lengthOf(element: MarkupElement, attribute: string, fallback: number, whole = 1): number {
  const value = element.getAttribute(attribute)?.trim() ?? ''
  const length = Number.parseFloat(value)
  if (!Number.isFinite(length)) return fallback
  return value.endsWith('%') ? (length / 100) * whole : length
}

function stopsOf(gradient: MarkupElement): GradientStop[] {
  const stops = Array.from(gradient.getElementsByTagName('stop'), (stop) => {
    const said = ownStyle(stop)
    const color = parseColor(said('stop-color') ?? '#000000')
    return {
      color: { ...color, a: color.a * opacityIn(said('stop-opacity')) },
      position: Math.min(1, Math.max(0, lengthOf(stop, 'offset', 0)))
    }
  })
  return stops.sort((a, b) => a.position - b.position)
}

/** The lengths that a whole one is, for shares of the box painted or of the part shown. */
interface Wholes extends Size {
  diagonal: number
}

const UNIT_BOX: Wholes = { width: 1, height: 1, diagonal: 1 }

function linePoints(line: MarkupElement, { width, height }: Wholes): SVGGradient['points'] {
  const start = { x: lengthOf(line, 'x1', 0, width), y: lengthOf(line, 'y1', 0, height) }
  const end = { x: lengthOf(line, 'x2', width, width), y: lengthOf(line, 'y2', 0, height) }
  return [start, end, { x: start.x - (end.y - start.y), y: start.y + (end.x - start.x) }]
}

function circlePoints(
  circle: MarkupElement,
  { width, height, diagonal }: Wholes
): SVGGradient['points'] {
  const x = lengthOf(circle, 'cx', width / 2, width)
  const y = lengthOf(circle, 'cy', height / 2, height)
  const radius = lengthOf(circle, 'r', diagonal / 2, diagonal)
  return [
    { x, y },
    { x: x + radius, y },
    { x, y: y + radius }
  ]
}

/** The gradients an SVG that shows this much of its drawing defines; none when it cannot be read. */
export function parseSVGGradients(svg: string, { width, height }: Size): SVGGradients {
  const shown = { width, height, diagonal: Math.hypot(width, height) / Math.SQRT2 }
  const gradients = new Map<string, SVGGradient>()
  const root: MarkupElement | null = parseSVGDocument(svg)?.documentElement ?? null
  const elementsOf = (tag: string) => Array.from(root?.getElementsByTagName(tag) ?? [])
  const lines = elementsOf('linearGradient')
  const circles = elementsOf('radialGradient')
  const byId = new Map(
    [...lines, ...circles].map((element) => [element.getAttribute('id'), element])
  )
  const read = (
    elements: MarkupElement[],
    type: SVGGradient['type'],
    pointsOf: typeof linePoints
  ) => {
    for (const element of elements) {
      const id = element.getAttribute('id')
      if (!id) continue
      const gradient = withTemplates(element, byId)
      const isRelativeToBox = gradient.getAttribute('gradientUnits') !== 'userSpaceOnUse'
      gradients.set(id, {
        type,
        isRelativeToBox,
        transform: gradient.getAttribute('gradientTransform'),
        stops: stopsOf(gradient),
        points: pointsOf(gradient, isRelativeToBox ? UNIT_BOX : shown)
      })
    }
  }
  read(lines, 'GRADIENT_LINEAR', linePoints)
  read(circles, 'GRADIENT_RADIAL', circlePoints)
  const patterns = elementsOf('pattern').map((pattern) => pattern.getAttribute('id') ?? '')
  return { byId: gradients, servers: new Set([...gradients.keys(), ...patterns]) }
}

/** The gradient that a fill such as `url(#sky)` names. */
function gradientOf(fill: string | null, gradients: SVGGradients): SVGGradient | undefined {
  const id = fill && /^\s*url\(\s*["']?\s*#\s*([^\s"')]+)\s*["']?\s*\)/.exec(fill)?.[1]
  return id ? gradients.byId.get(id) : undefined
}

/** Where a path that a gradient fills is. */
export interface PaintedPlace {
  /** From the path's own coordinates to those its layer is in. */
  matrix: Mat3
  /** The box of its layer before it is turned about its middle. */
  layer: Rect & Pick<SceneNode, 'rotation'>
  /** The box around the path in its own coordinates. */
  own: () => Rect
}

/** From a layer's own axes to those it is placed in. */
export function layerMatrix({ x, y, width, height, rotation }: PaintedPlace['layer']): Mat3 {
  const radians = (rotation * Math.PI) / 180
  return Matrix.multiply(Matrix.translated(x, y), Matrix.rotated(radians, width / 2, height / 2))
}

/**
 * The gradient fill that a path's `fill` names, or null when it names none that can be drawn.
 */
export function resolveGradientFill(
  fill: string | null,
  gradients: SVGGradients,
  { matrix, layer, own }: PaintedPlace
): Fill | null {
  const gradient = gradientOf(fill, gradients)
  if (!gradient || gradient.stops.length === 0) return null
  if (layer.width <= 0 && layer.height <= 0) return null

  const { type, stops, transform, isRelativeToBox } = gradient
  const box = isRelativeToBox ? own() : null
  // Shares of a box without a width or a height, such as that of a straight line, say nothing.
  if (box && (box.width <= 0 || box.height <= 0)) return null
  const toLayer = Matrix.multiply(
    Matrix.scaled(1 / (layer.width || 1), 1 / (layer.height || 1)),
    Matrix.invert(layerMatrix(layer)) ?? Matrix.identity(),
    matrix
  )
  const [origin, first, second] = gradient.points.map((point) => {
    const said = transformSVGPoint(point, transform)
    const inOwn = box ? { x: box.x + said.x * box.width, y: box.y + said.y * box.height } : said
    return Matrix.mapPoint(toLayer, inOwn)
  })
  return {
    type,
    color: stops[0].color,
    opacity: 1,
    visible: true,
    gradientStops: stops,
    gradientTransform:
      type === 'GRADIENT_RADIAL'
        ? ellipticalGradientTransform(origin, first, second)
        : linearGradientTransformFromAxes(origin, first, {
            x: second.x - origin.x,
            y: second.y - origin.y
          })
  }
}

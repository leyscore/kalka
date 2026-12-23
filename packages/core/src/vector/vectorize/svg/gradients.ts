/**
 * SVG gradients as gradient fills. Tools that trace images draw shaded areas with them, and those
 * would turn black without one. A gradient is kept as three points in its own units, which go
 * through the same transforms as the path it fills, then into the box around that path.
 */
import type { Fill, GradientSpread, GradientStop, SceneNode } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'
import {
  ellipticalGradientTransform,
  linearGradientTransformFromAxes
} from '@kalka/scene-graph/gradient'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'
import type { Rect, Size, Vector } from '@kalka/scene-graph/primitives'

import { BLACK } from '#core/constants'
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
  spread: GradientSpread
  /** Where a circle starts, in gradient space. */
  focus?: Fill['gradientFocus']
}

export interface SVGGradients {
  byId: ReadonlyMap<string, SVGGradient>
  /** The ids of all that a paint can name, patterns too. */
  servers: ReadonlySet<string>
  patterns: ReadonlySet<string>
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

const SPREADS: Readonly<Record<string, GradientSpread>> = { repeat: 'REPEAT', reflect: 'REFLECT' }

/** Where a circle starts, in the square around it: its middle unless it says. */
function focusOf(circle: MarkupElement, wholes: Wholes, points: SVGGradient['points']) {
  const { width, height, diagonal } = wholes
  const [center, right] = points
  const radius = right.x - center.x
  if (radius <= 0) return { x: 0.5, y: 0.5, radius: 0 }
  const share = (length: number) => length / (2 * radius)
  return {
    x: 0.5 + share(lengthOf(circle, 'fx', center.x, width) - center.x),
    y: 0.5 + share(lengthOf(circle, 'fy', center.y, height) - center.y),
    radius: share(lengthOf(circle, 'fr', 0, diagonal))
  }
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
      const wholes = isRelativeToBox ? UNIT_BOX : shown
      const points = pointsOf(gradient, wholes)
      gradients.set(id, {
        type,
        isRelativeToBox,
        transform: gradient.getAttribute('gradientTransform'),
        stops: stopsOf(gradient),
        points,
        spread: SPREADS[gradient.getAttribute('spreadMethod') ?? ''] ?? 'PAD',
        ...(type === 'GRADIENT_RADIAL' && { focus: focusOf(gradient, wholes, points) })
      })
    }
  }
  read(lines, 'GRADIENT_LINEAR', linePoints)
  read(circles, 'GRADIENT_RADIAL', circlePoints)
  const patterns = new Set(
    elementsOf('pattern').flatMap((pattern) => pattern.getAttribute('id') || [])
  )
  return { byId: gradients, patterns, servers: new Set([...gradients.keys(), ...patterns]) }
}

/** What a fill such as `url(#sky)` names. */
const namedBy = (fill: string | null) =>
  (fill && /^\s*url\(\s*["']?\s*#\s*([^\s"')]+)\s*["']?\s*\)/.exec(fill)?.[1]) || undefined

/** The fill of a page's shape that a pattern paints, or null when its `fill` names none. */
export function resolvePatternFill(fill: string | null, { patterns }: SVGGradients): Fill | null {
  const id = namedBy(fill)
  if (id === undefined || !patterns.has(id)) return null
  return { type: 'PATTERN', color: BLACK, opacity: 1, visible: true, patternElement: id }
}

/** Where a path that a gradient fills is. */
export interface PaintedPlace {
  /** From the path's own coordinates to those its layer is in. */
  matrix: Mat3
  /** The box of its layer before it is turned about its middle. */
  layer: Rect & Pick<SceneNode, 'rotation'>
  /** The box around the path in its own coordinates. */
  own: () => Rect
  /** Whether it is a page's, whose gradients keep what only an SVG can say. */
  isPage: boolean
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
  { matrix, layer, own, isPage }: PaintedPlace
): Fill | null {
  const gradient = gradients.byId.get(namedBy(fill) ?? '')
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
    ...(isPage && { gradientSpread: gradient.spread }),
    ...(isPage && gradient.focus && { gradientFocus: gradient.focus }),
    gradientTransform:
      type === 'GRADIENT_RADIAL'
        ? ellipticalGradientTransform(origin, first, second)
        : linearGradientTransformFromAxes(origin, first, {
            x: second.x - origin.x,
            y: second.y - origin.y
          })
  }
}

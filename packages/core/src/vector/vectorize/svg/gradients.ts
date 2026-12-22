/**
 * SVG gradients as gradient fills. Tools that trace images draw shaded areas with them, and those
 * would turn black without one. A gradient is kept as three points in its own units, which go
 * through the same transforms as the path it fills, then into the box around that path.
 */
import type { Fill, GradientStop } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'
import {
  ellipticalGradientTransform,
  linearGradientTransformFromAxes
} from '@kalka/scene-graph/gradient'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import { parseSVGDocument } from '#core/io/formats/svg/document'

import { mapSVGPointToViewport, transformSVGPoint, type SVGViewportMapping } from './transform'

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

export type SVGGradients = ReadonlyMap<string, SVGGradient>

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

/** A number or a percentage, or `fallback` for anything else. */
function lengthOf(element: MarkupElement, attribute: string, fallback: number): number {
  const value = element.getAttribute(attribute)?.trim() ?? ''
  const length = Number.parseFloat(value)
  if (value.endsWith('%')) return length / 100
  return Number.isFinite(length) ? length : fallback
}

function stopsOf(gradient: MarkupElement): GradientStop[] {
  const stops = Array.from(gradient.getElementsByTagName('stop'), (stop, index) => {
    const color = parseColor(stop.getAttribute('stop-color') ?? '#000000')
    const position = lengthOf(stop, 'offset', index === 0 ? 0 : 1)
    const opacity = Number.parseFloat(stop.getAttribute('stop-opacity') ?? '')
    return {
      color: Number.isFinite(opacity) ? { ...color, a: opacity } : color,
      position: Math.min(1, Math.max(0, position))
    }
  })
  return stops.sort((a, b) => a.position - b.position)
}

function linePoints(line: MarkupElement, isRelativeToBox: boolean): SVGGradient['points'] {
  const start = { x: lengthOf(line, 'x1', 0), y: lengthOf(line, 'y1', 0) }
  const end = { x: lengthOf(line, 'x2', isRelativeToBox ? 1 : 0), y: lengthOf(line, 'y2', 0) }
  return [start, end, { x: start.x - (end.y - start.y), y: start.y + (end.x - start.x) }]
}

function circlePoints(circle: MarkupElement): SVGGradient['points'] {
  const [x, y, radius] = ['cx', 'cy', 'r'].map((name) => lengthOf(circle, name, 0.5))
  return [
    { x, y },
    { x: x + radius, y },
    { x, y: y + radius }
  ]
}

/** The gradients an SVG defines, by id; none when it cannot be read. */
export function parseSVGGradients(svg: string): SVGGradients {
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
        points: pointsOf(gradient, isRelativeToBox)
      })
    }
  }
  read(lines, 'GRADIENT_LINEAR', linePoints)
  read(circles, 'GRADIENT_RADIAL', circlePoints)
  return gradients
}

/** The gradient that a fill such as `url(#sky)` names. */
function gradientOf(fill: string | null, gradients: SVGGradients): SVGGradient | undefined {
  const id = fill && /^\s*url\(\s*#\s*([^\s)]+)\s*\)\s*$/.exec(fill)?.[1]
  return id ? gradients.get(id) : undefined
}

/**
 * The gradient fill that a path's `fill` names, or null when it names none that can be drawn.
 * `box` is the one around the path once drawn.
 */
export function resolveGradientFill(
  fill: string | null,
  gradients: SVGGradients,
  pathTransform: string | null,
  viewport: SVGViewportMapping,
  box: Rect
): Fill | null {
  const gradient = gradientOf(fill, gradients)
  if (!gradient || gradient.stops.length === 0) return null
  if (box.width <= 0 || box.height <= 0) return null

  const { type, stops, transform, isRelativeToBox } = gradient
  const drawn = (point: Vector): Vector => {
    if (!isRelativeToBox) {
      return mapSVGPointToViewport(point, [transform, pathTransform], viewport)
    }
    const { x, y } = transformSVGPoint(point, transform)
    return { x: box.x + x * box.width, y: box.y + y * box.height }
  }
  const [origin, first, second] = gradient.points.map((point) => {
    const { x, y } = drawn(point)
    return { x: (x - box.x) / box.width, y: (y - box.y) / box.height }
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

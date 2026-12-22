import svgpath from 'svgpath'

import type { Mat3 } from '@kalka/scene-graph/matrix'
import type { Rect, Size, Vector } from '@kalka/scene-graph/primitives'

type SVGPath = ReturnType<typeof svgpath>

/** How an SVG's own coordinates land in the box it is drawn in. */
export interface SVGViewportMapping {
  space: Rect
  scaleX: number
  scaleY: number
  offsetX: number
  offsetY: number
}

/** How much of the room left over goes before the drawing, from half an alignment: `xMid`, `YMax`. */
function shareBefore(alignment: string): number {
  if (alignment.endsWith('Mid')) return 1 / 2
  return alignment.endsWith('Max') ? 1 : 0
}

/**
 * Fits `space` in `bounds` as a `preserveAspectRatio` attribute asks, or stretches it over them
 * for `none`.
 */
export function resolveSVGViewportMapping(
  preserveAspectRatio: string | null | undefined,
  space: Rect,
  bounds: Size
): SVGViewportMapping {
  const scaleX = bounds.width / space.width
  const scaleY = bounds.height / space.height
  const stretched = { space, scaleX, scaleY, offsetX: 0, offsetY: 0 }
  const words = (preserveAspectRatio ?? '').trim().split(/\s+/)
  if (words.includes('none')) return stretched

  const scale = words.includes('slice') ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY)
  const alignment = words.find((word) => word.startsWith('x')) ?? 'xMidYMid'
  return {
    space,
    scaleX: scale,
    scaleY: scale,
    offsetX: (bounds.width - space.width * scale) * shareBefore(alignment.slice(0, 4)),
    offsetY: (bounds.height - space.height * scale) * shareBefore(alignment.slice(4))
  }
}

type ReadAttribute = (name: string) => string | null | undefined

/** The numbers of a `viewBox` that has a size; null for any other. */
export function viewBoxOf(read: ReadAttribute): Rect | null {
  const [x, y, width, height] = (read('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  return width > 0 && height > 0 ? { x, y, width, height } : null
}

/**
 * The `transform` that does what an `<svg>` in another, or a `<symbol>`, does to what is in it:
 * it is a box of its own, as large as the one `around` it unless it says, that its `viewBox`
 * fills. Null where it changes nothing. `use` reads the `<use>` that draws it, whose size goes before its own.
 */
export function nestedViewport(
  own: ReadAttribute,
  around: Size,
  use?: ReadAttribute
): { transform: string | null; size: Size } {
  const length = (text: string | null | undefined, whole: number, otherwise: number) => {
    const value = Number.parseFloat(text ?? '')
    if (!Number.isFinite(value)) return otherwise
    return text?.trim().endsWith('%') ? (value / 100) * whole : value
  }
  const width = length(use?.('width') ?? own('width'), around.width, around.width)
  const height = length(use?.('height') ?? own('height'), around.height, around.height)
  const x = length(own('x'), around.width, 0)
  const y = length(own('y'), around.height, 0)
  const space = viewBoxOf(own)
  const move = x === 0 && y === 0 ? null : `translate(${x} ${y})`
  if (!space) return { transform: move, size: { width, height } }
  const fit = resolveSVGViewportMapping(own('preserveAspectRatio'), space, { width, height })
  const { scaleX, scaleY, offsetX, offsetY } = fit
  const transform = `translate(${x + offsetX} ${y + offsetY}) scale(${scaleX} ${scaleY}) translate(${-space.x} ${-space.y})`
  return { transform, size: space }
}

function intoViewport(path: SVGPath, mapping: SVGViewportMapping): SVGPath {
  return path
    .translate(-mapping.space.x, -mapping.space.y)
    .scale(mapping.scaleX, mapping.scaleY)
    .translate(mapping.offsetX, mapping.offsetY)
}

export function mapSVGPathToViewport(d: string, mapping: SVGViewportMapping): string {
  return intoViewport(svgpath(d), mapping).toString()
}

/** Where each subpath starts. */
export function subpathStarts(path: SVGPath): Vector[] {
  const starts: Vector[] = []
  path.abs().iterate((segment) => {
    if (segment[0] === 'M') starts.push({ x: segment[1], y: segment[2] })
  })
  return starts
}

/** A point through an SVG transform attribute, such as a gradient's own transform. */
export function transformSVGPoint(point: Vector, transform: string | null): Vector {
  if (!transform) return point
  return subpathStarts(svgpath(`M${point.x} ${point.y}`).transform(transform))[0] ?? point
}

/** A point through each transform attribute in turn, then into the box the SVG is drawn in. */
export function mapSVGPointToViewport(
  point: Vector,
  transforms: Array<string | null>,
  mapping: SVGViewportMapping
): Vector {
  const path = svgpath(`M${point.x} ${point.y}`)
  for (const transform of transforms) if (transform) path.transform(transform)
  return subpathStarts(intoViewport(path, mapping))[0] ?? point
}

/** Path data through a transform attribute, or as it was when the attribute makes no sense. */
export function applySVGTransformToPath(d: string, transform: string | null): string {
  if (!transform || transform === 'none') return d
  try {
    return svgpath(d).transform(transform).toString()
  } catch (error) {
    console.warn('Ignoring unsupported SVG transform:', transform, error)
    return d
  }
}

/** The matrix from an element's own coordinates, under `transform`, to the box drawn in. */
export function svgMatrix(transform: string | null, viewport: SVGViewportMapping): Mat3 {
  // The origin and the ends of both axes, each as a subpath of its own.
  const data = applySVGTransformToPath('M0 0M1 0M0 1', transform)
  const starts = subpathStarts(svgpath(mapSVGPathToViewport(data, viewport)))
  const [origin = { x: 0, y: 0 }, right = { x: 1, y: 0 }, down = { x: 0, y: 1 }] = starts
  const x = { x: right.x - origin.x, y: right.y - origin.y }
  const y = { x: down.x - origin.x, y: down.y - origin.y }
  return [x.x, y.x, origin.x, x.y, y.y, origin.y, 0, 0, 1]
}

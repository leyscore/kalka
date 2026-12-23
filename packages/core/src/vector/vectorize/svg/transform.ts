import svgpath from 'svgpath'

import type { Mat3 } from '@kalka/scene-graph/matrix'
import type { Rect, Size, Vector } from '@kalka/scene-graph/primitives'

type SVGPath = ReturnType<typeof svgpath>

/** How an SVG's own coordinates land in the box it is drawn in. */
export interface SVGViewport {
  /** The part of the drawing's own coordinates that is shown. */
  shown: Rect
  scale: Vector
  /** The room left before it in the box. */
  margin: Vector
}

/** How much of the room left over goes before the drawing, from half an alignment: `xMid`, `YMax`. */
function shareBefore(alignment: string): number {
  if (alignment.endsWith('Mid')) return 1 / 2
  return alignment.endsWith('Max') ? 1 : 0
}

/** What is shown of an SVG, drawn over the whole box whatever that does to its proportions. */
export function stretchedViewport(shown: Rect, box: Size): SVGViewport {
  const scale = { x: box.width / shown.width, y: box.height / shown.height }
  return { shown, scale, margin: { x: 0, y: 0 } }
}

/** What is shown of an SVG, fitted in the box as a `preserveAspectRatio` attribute asks. */
export function fittedViewport(
  ratio: string | null | undefined,
  shown: Rect,
  box: Size
): SVGViewport {
  const stretched = stretchedViewport(shown, box)
  const { x: scaleX, y: scaleY } = stretched.scale
  const words = (ratio ?? '').trim().split(/\s+/)
  if (words.includes('none')) return stretched

  const scale = words.includes('slice') ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY)
  const alignment = words.find((word) => word.startsWith('x')) ?? 'xMidYMid'
  const margin = {
    x: (box.width - shown.width * scale) * shareBefore(alignment.slice(0, 4)),
    y: (box.height - shown.height * scale) * shareBefore(alignment.slice(4))
  }
  return { shown, scale: { x: scale, y: scale }, margin }
}

type ReadAttribute = (name: string) => string | null | undefined

/** The numbers of a `viewBox` that has a size; null for any other. */
export function viewBoxOf(read: ReadAttribute): Rect | null {
  const [x, y, width, height] = (read('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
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
  const { scale, margin } = fittedViewport(own('preserveAspectRatio'), space, { width, height })
  const transform = `translate(${x + margin.x} ${y + margin.y}) scale(${scale.x} ${scale.y}) translate(${-space.x} ${-space.y})`
  return { transform, size: space }
}

const intoViewport = (path: SVGPath, { shown, scale, margin }: SVGViewport): SVGPath =>
  path.translate(-shown.x, -shown.y).scale(scale.x, scale.y).translate(margin.x, margin.y)

export function mapSVGPathToViewport(d: string, viewport: SVGViewport): string {
  return intoViewport(svgpath(d), viewport).toString()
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

/** Path data through a transform attribute, or as it was when the attribute makes no sense. */
export function transformSVGPath(data: string, transform: string | null = null): string {
  const applies = transform !== null && transform !== '' && transform !== 'none'
  try {
    return applies ? svgpath(data).transform(transform).toString() : data
  } catch (reason) {
    console.warn('Ignoring unsupported SVG transform:', transform, reason)
    return data
  }
}

/** The matrix from an element's own coordinates, under `transform`, to the box drawn in. */
export function svgMatrix(transform: string | null, viewport: SVGViewport): Mat3 {
  // The origin and the ends of both axes, each as a subpath of its own.
  const data = transformSVGPath('M0 0M1 0M0 1', transform)
  const starts = subpathStarts(svgpath(mapSVGPathToViewport(data, viewport)))
  const [origin = { x: 0, y: 0 }, right = { x: 1, y: 0 }, down = { x: 0, y: 1 }] = starts
  const x = { x: right.x - origin.x, y: right.y - origin.y }
  const y = { x: down.x - origin.x, y: down.y - origin.y }
  return [x.x, y.x, origin.x, x.y, y.y, origin.y, 0, 0, 1]
}

/** Matrices written with a few decimals still turn a drawing without skewing it. */
const SKEW = 1e-4

/**
 * The degrees a matrix turns a drawing by; null for one that skews it, which no turn does. One
 * that also mirrors it is told as the least turn that gives the same box.
 */
export function turnOf([xx, yx, , xy, yy]: Mat3): number | null {
  const across = Math.hypot(xx, xy)
  const down = Math.hypot(yx, yy)
  if (across === 0 || down === 0) return 0
  if (Math.abs(xx * yx + xy * yy) > SKEW * across * down) return null
  const degrees = (Math.atan2(xy, xx) * 180) / Math.PI
  if (Math.abs(degrees) < 1e-6) return 0
  const isMirrored = xx * yy - yx * xy < 0
  return isMirrored && Math.abs(degrees) > 90 ? degrees - Math.sign(degrees) * 180 : degrees
}

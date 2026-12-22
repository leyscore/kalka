import svgpath from 'svgpath'

import type { Rect, Size, Vector } from '@kalka/scene-graph/primitives'

import { parseSVGDocument } from '#core/io/formats/svg/document'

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

/** What is shown of an SVG, fitted in the box as its `preserveAspectRatio` attribute asks. */
export function fittedViewport(svg: string, shown: Rect, box: Size): SVGViewport {
  const stretched = stretchedViewport(shown, box)
  const { x: scaleX, y: scaleY } = stretched.scale
  const root = parseSVGDocument(svg)?.documentElement
  const words = (root?.getAttribute('preserveAspectRatio') ?? '').trim().split(/\s+/)
  if (words.includes('none')) return stretched

  const scale = words.includes('slice') ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY)
  const alignment = words.find((word) => word.startsWith('x')) ?? 'xMidYMid'
  const margin = {
    x: (box.width - shown.width * scale) * shareBefore(alignment.slice(0, 4)),
    y: (box.height - shown.height * scale) * shareBefore(alignment.slice(4))
  }
  return { shown, scale: { x: scale, y: scale }, margin }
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

/** A point through each transform attribute in turn, then into the box the SVG is drawn in. */
export function mapSVGPointToViewport(
  point: Vector,
  transforms: Array<string | null>,
  viewport: SVGViewport
): Vector {
  const path = svgpath(`M${point.x} ${point.y}`)
  for (const transform of transforms) if (transform) path.transform(transform)
  return subpathStarts(intoViewport(path, viewport))[0] ?? point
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

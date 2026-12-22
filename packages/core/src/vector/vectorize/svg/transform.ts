import svgpath from 'svgpath'

import type { Rect, Size, Vector } from '@kalka/scene-graph/primitives'

import { parseSVGDocument } from '#core/io/formats/svg/document'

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

/** Stretches `space` over `bounds`, or fits it as the SVG's `preserveAspectRatio` asks. */
export function resolveSVGViewportMapping(
  svg: string,
  space: Rect,
  bounds: Size,
  preserveAspectRatio: boolean
): SVGViewportMapping {
  const scaleX = bounds.width / space.width
  const scaleY = bounds.height / space.height
  const stretched = { space, scaleX, scaleY, offsetX: 0, offsetY: 0 }
  if (!preserveAspectRatio) return stretched

  const root = parseSVGDocument(svg)?.documentElement
  const words = (root?.getAttribute('preserveAspectRatio') ?? '').trim().split(/\s+/)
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

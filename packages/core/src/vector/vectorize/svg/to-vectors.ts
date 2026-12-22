/**
 * SVG drawings as vector networks, in the box of the layer they go in.
 *
 * Tools that trace images often draw in the units of their `viewBox` and give the image's pixels
 * as width and height, so path data is scaled from the first before it is read.
 */
import svgpath from 'svgpath'

import type { Fill, Stroke, VectorNetwork } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'
import { computeBounds } from '@kalka/scene-graph/geometry'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'
import { parseSVGPath } from '@kalka/scene-graph/parse-path'
import type { Rect, Size } from '@kalka/scene-graph/primitives'

import { createPathStroke } from '#core/icons/path-style'
import { extractSVGContent } from '#core/icons/svg'
import type {
  IconPathInfo,
  SVGClipPathInfo,
  SVGClipPathRegion,
  SVGElementLayer,
  SVGTextInfo,
  SVGTextPiece,
  SVGTextRun
} from '#core/icons/types'
import { parseSVGDocument } from '#core/io/formats/svg/document'
import { parseSVGSize, parseSVGViewBox } from '#core/io/formats/svg/metadata'
import { computeAccurateBounds } from '#core/vector/segment'

import { parseSVGGradients, resolveGradientFill, type SVGGradients } from './gradients'
import {
  type SVGViewportMapping,
  applySVGTransformToPath,
  mapSVGPathToViewport,
  resolveSVGViewportMapping,
  svgMatrix
} from './transform'

export interface VectorizedClip {
  /** The `<clipPath>` element's `id`. */
  id: string
  /** One network per clip shape. */
  shapes: VectorNetwork[]
}

export interface VectorizedPath {
  vectorNetwork: VectorNetwork
  fills: Fill[]
  strokes: Stroke[]
  /** The clip regions around the path, ordered like `IconPathInfo.clipPaths`. */
  clips?: VectorizedClip[]
  elements: SVGElementLayer[]
  /** From the shape's own coordinates into the target bounds. */
  matrix: Mat3
}

/** SVG text, placed by the matrix from its element's coordinates into the target bounds. */
export type VectorizedTextPiece = Omit<SVGTextPiece, 'runs'> & {
  runs: Array<SVGTextRun & { fills: Fill[] }>
}

export interface VectorizedText {
  pieces: VectorizedTextPiece[]
  matrix: Mat3
  clips?: VectorizedClip[]
  elements: SVGElementLayer[]
  /** How many paths come before the text in drawing order. */
  pathIndex: number
}

export interface SVGVectorizeResult {
  paths: VectorizedPath[]
  texts: VectorizedText[]
  /** Tight bounds of path geometry in the target coordinate space. */
  contentBounds: Rect
}

/** Everything the paths and texts of one SVG are drawn with. */
interface Drawing {
  viewport: SVGViewportMapping
  gradients: SVGGradients
  /** What `currentColor` stands for, and what a shape without a fill is painted with. */
  defaultColor: string
  /** Clips already drawn, which many paths can share. */
  clips: Map<SVGClipPathRegion[], VectorizedClip[]>
}

/** An SVG drawn in a box of this size, or null when it holds nothing to draw. */
export function svgToVectorPaths(
  svgText: string,
  bounds: Size,
  options: { defaultColor?: string; preserveAspectRatio?: boolean } = {}
): SVGVectorizeResult | null {
  const content = extractSVGContent(svgText)
  if (content.paths.length === 0 && content.texts.length === 0) return null

  const { defaultColor = '#000000', preserveAspectRatio = false } = options
  const space = parseSVGViewBox(svgText) ?? { x: 0, y: 0, ...parseSVGSize(svgText) }
  const ratio = parseSVGDocument(svgText)?.documentElement?.getAttribute('preserveAspectRatio')
  const drawing: Drawing = {
    viewport: resolveSVGViewportMapping(preserveAspectRatio ? ratio : 'none', space, bounds),
    gradients: parseSVGGradients(svgText),
    defaultColor,
    clips: new Map()
  }
  const drawn = content.paths.map((path) => drawPath(path, drawing))
  const boxes = drawn.map(({ box }) => box).filter(({ width, height }) => width > 0 && height > 0)
  return {
    paths: drawn.map(({ path }) => path),
    texts: content.texts.map((text) => drawText(text, drawing)),
    contentBounds: computeBounds(boxes)
  }
}

function drawPath(path: IconPathInfo, drawing: Drawing): { path: VectorizedPath; box: Rect } {
  const { viewport, gradients, defaultColor } = drawing
  const transform = path.transform ?? null
  const solid = solidFillsOf(path, defaultColor)
  const data = mapSVGPathToViewport(applySVGTransformToPath(path.d, transform), viewport)
  const vectorNetwork = parseSVGPath(data, path.fillRule, {
    // A stroke would also trace the edge that closes an open subpath in the fill.
    includeOpenRegions: solid.length > 0 && !(path.stroke && path.stroke !== 'none')
  })
  const box = computeAccurateBounds(vectorNetwork)
  const gradient = resolveGradientFill(path.fill, gradients, transform, viewport, box)
  const drawn = {
    vectorNetwork,
    fills: gradient ? [{ ...gradient, opacity: path.fillOpacity }] : solid,
    strokes: strokesOf(path, box, drawing),
    clips: path.clipPaths && drawClips(path.clipPaths, drawing, box),
    elements: path.elements,
    matrix: svgMatrix(transform, viewport)
  }
  return { path: drawn, box }
}

function drawText(text: SVGTextInfo, drawing: Drawing): VectorizedText {
  const pieces = text.pieces.map((piece) => ({
    ...piece,
    runs: piece.runs.map((run) => ({
      ...run,
      fills: [solidFill(run.fill ?? 'currentColor', run.fillOpacity, drawing.defaultColor)]
    }))
  }))
  return {
    pieces,
    matrix: svgMatrix(text.transform, drawing.viewport),
    clips: text.clipPaths && drawClips(text.clipPaths, drawing, null),
    elements: text.elements,
    pathIndex: text.pathIndex
  }
}

function colorOf(paint: string, defaultColor: string) {
  return parseColor(paint === 'currentColor' ? defaultColor : paint)
}

function solidFill(paint: string, opacity: number, defaultColor: string): Fill {
  return { type: 'SOLID', color: colorOf(paint, defaultColor), opacity, visible: true }
}

/** A reference to a paint, such as a pattern, rather than a color. */
const isReference = (paint: string) => paint.trim().startsWith('url(')

function solidFillsOf(path: IconPathInfo, defaultColor: string): Fill[] {
  const { fill, stroke, fillOpacity } = path
  // Icons say `none` for shapes meant to be seen; a page means it.
  const isWritten = path.elements.at(-1)?.element !== undefined
  if (fill === null && !stroke && !isWritten) return [solidFill(defaultColor, 1, defaultColor)]
  if (!fill || fill === 'none' || (isWritten && isReference(fill))) return []
  return [solidFill(fill, fillOpacity, defaultColor)]
}

/** How much longer a length across a path is drawn than written, such as that of its stroke. */
function lengthScale(transform: string | null, viewport: SVGViewportMapping): number {
  if (!transform) return Math.min(viewport.scaleX, viewport.scaleY)
  return Matrix.scaleOf(svgMatrix(transform, viewport))
}

function strokesOf(path: IconPathInfo, box: Rect, drawing: Drawing): Stroke[] {
  if (!path.stroke || path.stroke === 'none') return []
  const { viewport, defaultColor, gradients } = drawing
  const gradient = resolveGradientFill(path.stroke, gradients, path.transform, viewport, box)
  if (!gradient && isReference(path.stroke)) return []
  const color = gradient ? gradient.color : colorOf(path.stroke, defaultColor)
  const scale = lengthScale(path.transform, viewport)
  const weight = path.strokeWidth * scale
  const stroke = createPathStroke(color, weight, path.strokeCap, path.strokeJoin)
  const dashes = path.dashes?.map((length) => length * scale)
  return [
    {
      ...stroke,
      ...gradient,
      opacity: path.strokeOpacity,
      ...(dashes && { dashPattern: dashes })
    }
  ]
}

/**
 * The clips around a path or a text. Some are given as fractions of the box of what they clip:
 * those are drawn for each, and have no shape around a text, whose box only its layout tells.
 */
function drawClips(
  regions: SVGClipPathRegion[],
  { viewport, clips }: Drawing,
  box: Rect | null
): VectorizedClip[] {
  const known = clips.get(regions)
  if (known) return known
  const inViewport = (data: string) => mapSVGPathToViewport(data, viewport)
  const inBox = ({ x, y, width, height }: Rect) => {
    return (data: string) => svgpath(data).scale(width, height).translate(x, y).toString()
  }
  const drawn = regions.map(({ id, units, paths }) => {
    if (units === 'userSpaceOnUse') return { id, shapes: drawClipShapes(paths, inViewport) }
    return { id, shapes: box ? drawClipShapes(paths, inBox(box)) : [] }
  })
  if (regions.every(({ units }) => units === 'userSpaceOnUse')) clips.set(regions, drawn)
  return drawn
}

function drawClipShapes(
  shapes: SVGClipPathInfo[],
  place: (data: string) => string
): VectorNetwork[] {
  return shapes.map(({ d, transform, fillRule }) =>
    parseSVGPath(place(applySVGTransformToPath(d, transform ?? null)), fillRule, {
      includeOpenRegions: true
    })
  )
}

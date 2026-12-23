/**
 * SVG drawings as vector networks, in the box of the layer they go in.
 *
 * Tools that trace images often draw in the units of their `viewBox` and give the image's pixels
 * as width and height, so path data is scaled from the first before it is read.
 */
import { once } from 'es-toolkit'
import svgpath from 'svgpath'

import {
  slantOf,
  type Fill,
  type SceneNode,
  type Stroke,
  type VectorNetwork
} from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'
import { computeBounds } from '@kalka/scene-graph/geometry'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'
import { parseSVGPath } from '@kalka/scene-graph/parse-path'
import type { Rect, Size } from '@kalka/scene-graph/primitives'

import { strokeOf } from '#core/icons/path-style'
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
import { turnedVector } from '#core/vector/vectorize/placement'

import {
  parseSVGGradients,
  resolveGradientFill,
  resolvePatternFill,
  layerMatrix,
  type PaintedPlace,
  type SVGGradients
} from './gradients'
import {
  fittedViewport,
  mapSVGPathToViewport,
  stretchedViewport,
  svgMatrix,
  transformSVGPath,
  turnOf
} from './transform'
import type { SVGViewport } from './viewport'

export interface VectorizedClip {
  /** What the SVG calls it. */
  id: string
  /** Its shapes; what is in any of them shows. */
  shapes: VectorNetwork[]
}

/** What is around something an SVG draws. */
interface Surrounded {
  /** The clip regions, ordered like `IconPathInfo.clipPaths`. */
  clips?: VectorizedClip[]
  /** The elements it is in, which become layers. */
  elements: SVGElementLayer[]
}

export interface VectorizedPath extends Surrounded, Pick<SceneNode, 'fills' | 'strokes' | 'slant'> {
  vectorNetwork: VectorNetwork
  /** From the shape's own coordinates to the box the SVG is drawn in. */
  matrix: Mat3
  /** The degrees its layer is turned by, for a shape of a page that is without being skewed. */
  turn: number
}

export interface VectorizedTextRun extends SVGTextRun, Pick<SceneNode, 'fills'> {
  /** The gradient it is filled with, once its layer is as large as its words. */
  gradient?: (layer: PaintedPlace['layer']) => Fill | null
}
export type VectorizedTextPiece = Omit<SVGTextPiece, 'runs'> & { runs: VectorizedTextRun[] }

export interface VectorizedText extends Surrounded, Pick<SVGTextInfo, 'pathIndex'> {
  pieces: VectorizedTextPiece[]
  /** From the coordinates of the text's element to the box the SVG is drawn in. */
  matrix: Mat3
}

export interface SVGVectorizeResult {
  paths: VectorizedPath[]
  texts: VectorizedText[]
  viewport: SVGViewport
  /** The box that the paths fill, once scaled. */
  contentBounds: Rect
}

interface SVGDrawingChoices {
  defaultColor?: string
  /** Fits the drawing as the SVG says, instead of stretching it over the box. */
  preserveAspectRatio?: boolean
}

/** Everything the paths and texts of one SVG are drawn with. */
interface Drawing {
  viewport: SVGViewport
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
  { defaultColor = '#000000', preserveAspectRatio = false }: SVGDrawingChoices = {}
): SVGVectorizeResult | null {
  const content = extractSVGContent(svgText)
  if (content.paths.length === 0 && content.texts.length === 0) return null

  const space = parseSVGViewBox(svgText) ?? { x: 0, y: 0, ...parseSVGSize(svgText) }
  const ratio = parseSVGDocument(svgText)?.documentElement?.getAttribute('preserveAspectRatio')
  const drawing: Drawing = {
    viewport: preserveAspectRatio
      ? fittedViewport(ratio, space, bounds)
      : stretchedViewport(space, bounds),
    gradients: parseSVGGradients(svgText, space),
    defaultColor,
    clips: new Map()
  }
  const drawn = content.paths.map((path) => drawPath(path, drawing))
  const boxes = drawn.map(({ box }) => box).filter(({ width, height }) => width > 0 && height > 0)
  return {
    paths: drawn.map(({ path }) => path),
    texts: content.texts.map((text) => drawText(text, drawing)),
    viewport: drawing.viewport,
    contentBounds: computeBounds(boxes)
  }
}

function drawPath(path: IconPathInfo, drawing: Drawing): { path: VectorizedPath; box: Rect } {
  const { viewport } = drawing
  const transform = path.transform ?? null
  const matrix = svgMatrix(transform, viewport)
  const degrees = isWritten(path) ? turnOf(matrix) : 0
  const turn = degrees ?? 0
  const solid = solidFillsOf(path, drawing)
  const data = mapSVGPathToViewport(transformSVGPath(path.d, transform), viewport)
  const vectorNetwork = parseSVGPath(data, path.fillRule, {
    // Open paths are closed for the fill only when no stroke would follow that edge.
    includeOpenRegions: solid.length > 0 && !path.stroke
  })
  const box = computeAccurateBounds(vectorNetwork)
  const own = once(() => computeAccurateBounds(parseSVGPath(path.d, path.fillRule)))
  const paint = (name: string | null) => {
    if (name === null || !isReference(name)) return null
    const isPage = isWritten(path)
    const pattern = isPage ? resolvePatternFill(name, drawing.gradients) : null
    if (pattern) return pattern
    const layer = turn === 0 ? { ...box, rotation: 0 } : turnedVector(vectorNetwork, turn)
    return resolveGradientFill(name, drawing.gradients, { matrix, layer, own, isPage })
  }
  const gradient = paint(path.fill)
  const drawn = {
    vectorNetwork,
    fills: gradient ? [{ ...gradient, opacity: path.fillOpacity }] : solid,
    strokes: strokesOf(path, paint, drawing),
    clips: path.clipPaths && drawClips(path.clipPaths, drawing, box),
    elements: path.elements,
    matrix,
    turn,
    slant: degrees === null ? slantOf(inLayer(matrix, own(), box), box) : null
  }
  return { path: drawn, box }
}

/** Where a square of one unit lands in a layer to be a box of an element's own coordinates. */
const inLayer = (matrix: Mat3, own: Rect, layer: Rect): Mat3 =>
  Matrix.multiply(
    Matrix.translated(-layer.x, -layer.y),
    matrix,
    Matrix.translated(own.x, own.y),
    Matrix.scaled(own.width, own.height)
  )

function drawText(text: SVGTextInfo, drawing: Drawing): VectorizedText {
  const matrix = svgMatrix(text.transform, drawing.viewport)
  const isPage = text.elements.at(-1)?.element !== undefined
  const pieces = text.pieces.map((piece) => ({
    ...piece,
    runs: piece.runs.map((run) => ({ ...run, ...textPaint(run, matrix, drawing, isPage) }))
  }))
  return {
    pieces,
    matrix,
    clips: text.clipPaths && drawClips(text.clipPaths, drawing, null),
    elements: text.elements,
    pathIndex: text.pathIndex
  }
}

function textPaint(
  { fill, fillOpacity }: SVGTextRun,
  matrix: Mat3,
  drawing: Drawing,
  isPage: boolean
): Pick<VectorizedTextRun, 'fills' | 'gradient'> {
  const paint = fill ?? 'currentColor'
  if (!isPage || !isReference(paint))
    return { fills: [solidFill(paint, fillOpacity, drawing.defaultColor)] }
  const pattern = resolvePatternFill(paint, drawing.gradients)
  if (pattern) return { fills: [{ ...pattern, opacity: fillOpacity }] }
  const color = colorInstead(paint, drawing)
  return {
    fills: color === null ? [] : [solidFill(color, fillOpacity, drawing.defaultColor)],
    gradient(layer) {
      const place = Matrix.multiply(Matrix.invert(matrix) ?? Matrix.identity(), layerMatrix(layer))
      const corners = Matrix.mapPoints(place, [0, 0, layer.width, layer.height])
      const [left, top, right, bottom] = corners
      const own = () => ({ x: left, y: top, width: right - left, height: bottom - top })
      const gradient = resolveGradientFill(paint, drawing.gradients, { matrix, layer, own, isPage })
      return gradient && { ...gradient, opacity: fillOpacity }
    }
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

/** Icons say `none` for shapes meant to be seen; a page means it. */
const isWritten = ({ elements }: IconPathInfo) => elements.at(-1)?.element !== undefined

/** The color after a reference to nothing the SVG has: `url(#gone) red`. */
function colorInstead(paint: string, { gradients }: Drawing): string | null {
  const [, id = '', color = ''] = /^\s*url\(([^)]*)\)\s*(.*)$/.exec(paint) ?? []
  const isGone = !gradients.servers.has(id.replaceAll(/["'#\s]/g, ''))
  return isGone && color && color !== 'none' ? color : null
}

function solidFillsOf(path: IconPathInfo, drawing: Drawing): Fill[] {
  const { defaultColor } = drawing
  const { fill, stroke, fillOpacity } = path
  if (fill === null && !stroke && !isWritten(path))
    return [solidFill(defaultColor, 1, defaultColor)]
  if (!fill || fill === 'none') return []
  const paint = isWritten(path) && isReference(fill) ? colorInstead(fill, drawing) : fill
  return paint === null ? [] : [solidFill(paint, fillOpacity, defaultColor)]
}

/** How much longer a length across a path is drawn than written, such as that of its stroke. */
function lengthScale(transform: string | null, viewport: SVGViewport): number {
  if (!transform) return Math.min(viewport.scale.x, viewport.scale.y)
  return Matrix.scaleOf(svgMatrix(transform, viewport))
}

function strokesOf(
  { stroke, transform }: IconPathInfo,
  paint: (name: string) => Fill | null,
  drawing: Drawing
): Stroke[] {
  if (!stroke) return []
  const { viewport, defaultColor } = drawing
  const gradient = paint(stroke.paint)
  const plain = isReference(stroke.paint) ? colorInstead(stroke.paint, drawing) : stroke.paint
  if (!gradient && plain === null) return []
  const color = gradient ? gradient.color : colorOf(plain ?? stroke.paint, defaultColor)
  const scale = lengthScale(transform, viewport)
  const drawn = strokeOf({ ...stroke, width: stroke.width * scale }, color)
  const dashPattern = stroke.dashes?.map((length) => length * scale)
  return [{ ...drawn, ...gradient, opacity: stroke.opacity, ...(dashPattern && { dashPattern }) }]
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
    parseSVGPath(place(transformSVGPath(d, transform)), fillRule, {
      includeOpenRegions: true
    })
  )
}

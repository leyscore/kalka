import type { GeometryPath, SceneNode, Stroke } from '@kalka/scene-graph'
import {
  arrowLinesSegments,
  collectArrowEndpoints,
  equilateralArrowPoints,
  isArrowCap,
  lineArrowEndpoints,
  type ArrowEndpoint
} from '@kalka/scene-graph/arrow-caps'
import { strokeOverflow } from '@kalka/scene-graph/geometry'
import { isGradientFill } from '@kalka/scene-graph/gradient'

import { strokeParts } from '#core/vector/closed-parts'
import { strokeOutlineSVGPath } from '#core/vector/stroke-outline'

import type { SVGDrawing } from './drawing'
import { svg, type SVGAttrs, type SVGNode } from './node'
import { paintValue } from './paint'
import { gradientServer } from './paint/gradient'
import { evenOdd, geometryBlobToSVGPath, round } from './paths'
import { pointList } from './shapes'

/** The limit SVG cuts pointed corners at when a stroke gives none. */
const SVG_MITER_LIMIT = 4

/** The stroke a layer draws: its first visible one, painted. */
export interface LayerStroke {
  stroke: Stroke
  paint: string
  /** Undefined for an opaque stroke, which needs no attribute. */
  opacity: number | undefined
  /** What a shape takes to draw it centred on its edge. */
  attrs: SVGAttrs
}

/**
 * A stroke's paint. A gradient is laid on the layer's box, as the canvas draws it, and reaches
 * as far as the stroke does, arrowheads included.
 */
function strokePaint(stroke: Stroke, node: SceneNode, drawing: SVGDrawing): string | null {
  if (stroke.type === 'SOLID') return drawing.color(stroke.color)
  // Its opacity is written as the stroke's own, below.
  const paint = { ...stroke, opacity: 1 }
  if (!isGradientFill(stroke.type)) return paintValue(paint, node, drawing)
  const reach = strokeOverflow([stroke], node.strokeCap, node.vectorNetwork)
  const server = gradientServer(paint, node, drawing, reach)
  return server && drawing.define(server)
}

/** The cap a stroke ends with: its own, or the layer's. */
const capOf = (stroke: Stroke, node: SceneNode) => stroke.cap ?? node.strokeCap

/** `stroke-linecap`; an arrow is a head drawn of its own on a shaft that ends flat. */
function lineCap(stroke: Stroke, node: SceneNode): string | undefined {
  const cap = capOf(stroke, node)
  return cap === 'NONE' || isArrowCap(cap) ? undefined : cap.toLowerCase()
}

/** How corners are joined, the way the stroke or its layer says; SVG's defaults are left out. */
function lineJoin({ join }: Stroke, { strokeJoin, strokeMiterLimit }: SceneNode): SVGAttrs {
  const joined = join ?? strokeJoin
  if (joined !== 'MITER') return { 'stroke-linejoin': joined.toLowerCase() }
  if (strokeMiterLimit === SVG_MITER_LIMIT) return {}
  // SVG takes no limit under 1, which cuts every corner already.
  return { 'stroke-miterlimit': Math.max(1, round(strokeMiterLimit)) }
}

function dashes({ dashPattern }: Stroke): string | undefined {
  return dashPattern?.length ? dashPattern.map((length) => round(length)).join(' ') : undefined
}

/** The stroke `node` draws, or null when none is visible or its paint has nothing to show. */
export function layerStroke(
  node: SceneNode,
  drawing: SVGDrawing,
  paintAs?: string
): LayerStroke | null {
  const stroke = node.strokes.find(({ visible }) => visible)
  const own = stroke && strokePaint(stroke, node, drawing)
  if (!own) return null
  const paint = paintAs ?? own
  const opacity = stroke.opacity < 1 ? round(stroke.opacity) : undefined
  const attrs = {
    stroke: paint,
    'stroke-width': round(stroke.weight),
    'stroke-opacity': opacity,
    'stroke-linecap': lineCap(stroke, node),
    ...lineJoin(stroke, node),
    'stroke-dasharray': dashes(stroke)
  }
  return { stroke, paint, opacity, attrs }
}

// --- Arrowheads ---

function arrowEnds(node: SceneNode, stroke: Stroke): ArrowEndpoint[] {
  const cap = capOf(stroke, node)
  const { width, height, vectorNetwork } = node
  if (node.type === 'LINE') return lineArrowEndpoints(width, height, cap, vectorNetwork)
  return node.type === 'VECTOR' && vectorNetwork ? collectArrowEndpoints(vectorNetwork, cap) : []
}

/**
 * Arrowheads at a line's or an open path's ends, in the stroke's paint: a filled triangle, or two
 * wings stroked at the shaft's weight, as the canvas draws them.
 */
export function arrowheads(node: SceneNode, { stroke, paint, opacity }: LayerStroke): SVGNode[] {
  const { weight } = stroke
  return arrowEnds(node, stroke).flatMap(({ cap, x, y, angle }) => {
    if (cap === 'ARROW_EQUILATERAL') {
      const points = pointList(equilateralArrowPoints({ x, y, angle }, weight))
      return [svg('polygon', { points, fill: paint, 'fill-opacity': opacity })]
    }
    const wingPaint = { stroke: paint, 'stroke-width': round(weight), 'stroke-opacity': opacity }
    return arrowLinesSegments({ x, y, angle }, weight).map(({ from, to }) => {
      const ends = { x1: round(from.x), y1: round(from.y), x2: round(to.x), y2: round(to.y) }
      return svg('line', { ...ends, ...wingPaint })
    })
  })
}

// --- Strokes SVG has no attribute for ---

/**
 * Layers whose shape stays open, or is made of other layers: their strokes have no inside. The
 * closed part of a vector has one, which `vectorStrokeBesideEdge` draws.
 */
const WITHOUT_INSIDE: ReadonlySet<SceneNode['type']> = new Set([
  'LINE',
  'VECTOR',
  'TEXT',
  'GROUP',
  'BOOLEAN_OPERATION'
])

/** Whether the stroke sits inside or outside a closed shape, which SVG cannot say by itself. */
export function sitsBesideEdge(node: SceneNode, { stroke }: LayerStroke): boolean {
  return stroke.align !== 'CENTER' && !WITHOUT_INSIDE.has(node.type)
}

/**
 * A stroke inside or outside the edge: centred on it at twice the weight, then clipped to the
 * shape, or masked to what lies outside it. `shape` draws the layer's outline with the given
 * paint attributes, and `margin` is how far past the layer the mask lets the stroke show.
 */
export function strokeBesideEdge(
  node: SceneNode,
  { stroke, attrs }: LayerStroke,
  shape: (attrs: SVGAttrs) => SVGNode[],
  drawing: SVGDrawing,
  margin = stroke.weight * 2
): SVGNode {
  const doubled = round(stroke.weight * 2)
  const drawn = shape({ fill: 'none', ...attrs, 'stroke-width': doubled })
  const inside = shape({ fill: '#000000' })
  if (stroke.align === 'INSIDE') {
    const clip = drawing.define(svg('clipPath', { id: drawing.nextId('clip') }, ...inside))
    return svg('g', { 'clip-path': clip }, ...drawn)
  }
  const area = {
    x: round(-margin),
    y: round(-margin),
    width: round(node.width + margin * 2),
    height: round(node.height + margin * 2)
  }
  const everywhere = svg('rect', { ...area, fill: '#FFFFFF' })
  const mask = { id: drawing.nextId('mask'), maskUnits: 'userSpaceOnUse', ...area }
  const outside = drawing.define(svg('mask', mask, everywhere, ...inside))
  return svg('g', { mask: outside }, ...drawn)
}

/**
 * The stroke of a vector set to one side: its closed part beside the edge, and its open part, which
 * has no sides, centred as ever; and the outlines its fill has the same holes with. Null when the
 * stroke is centred or nothing is closed.
 */
export function vectorStrokeBesideEdge(
  node: SceneNode,
  layerStroke: LayerStroke,
  drawing: SVGDrawing
): { stroke: SVGNode[]; fill: readonly GeometryPath[] } | null {
  const { stroke, attrs } = layerStroke
  if (node.type !== 'VECTOR' || stroke.align === 'CENTER') return null
  const { closed, open, fill } = strokeParts(node)
  if (closed.length === 0) return null

  /** Draws an outline with any paint; its path data is written once. */
  const shapeOf = ({ commandsBlob, windingRule }: GeometryPath) => {
    const rule = evenOdd(windingRule)
    const d = geometryBlobToSVGPath(commandsBlob)
    return (paint: SVGAttrs) => svg('path', { d, 'fill-rule': rule, 'clip-rule': rule, ...paint })
  }
  // The points of sharp corners reach as many weights out as the miter limit allows.
  const margin = stroke.weight * Math.max(2, node.strokeMiterLimit)
  const beside = (outlines: readonly GeometryPath[]) => {
    const shapes = outlines.map(shapeOf)
    const draw = (paint: SVGAttrs) => shapes.map((shape) => shape(paint))
    return strokeBesideEdge(node, layerStroke, draw, drawing, margin)
  }
  const elements = [
    // Inside, each shape keeps to itself; outside, none may cover another.
    ...(stroke.align === 'INSIDE' ? closed.map((outline) => beside([outline])) : [beside(closed)]),
    ...open.map((outline) => shapeOf(outline)({ fill: 'none', ...attrs })),
    ...arrowheads(node, layerStroke)
  ]
  return { stroke: elements, fill }
}

/** A stroke a width profile or a brush shapes, as a path filled with its paint; null otherwise. */
export function shapedStroke(
  node: SceneNode,
  { stroke, paint, opacity }: LayerStroke
): SVGNode | null {
  const d = strokeOutlineSVGPath(node, stroke)
  return d === null ? null : svg('path', { d, fill: paint, 'fill-opacity': opacity })
}

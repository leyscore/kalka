import type { Canvas } from 'canvaskit-wasm'

import { stacksFirstOnTop, type SceneGraph, type SceneNode } from '@kalka/scene-graph'
import { arrowCapOverflow } from '@kalka/scene-graph/arrow-caps'
import { computeDescendantVisualBounds } from '@kalka/scene-graph/geometry'
import type { Vector } from '@kalka/scene-graph/primitives'

import { nodeOrientationMatrix } from '#core/geometry'
import { fontManager } from '#core/text/fonts'

import { drawEffectsBehind, drawEffectsInFront, effectReach, shadowChild } from './effects'
import { layerFilter } from './effects/layer'
import { drawBooleanOperation } from './boolean'
import { drawLayoutGrids } from './layout-grids'
import { drawMasked } from './masks'
import { blendsAsLayer, skiaBlend } from './paint/blend'
import { drawFills, paintFills } from './paint/fills'
import {
  paintStrokes,
  plateShape,
  strokeComponentSet,
  strokeLayer,
  strokeSection
} from './paint/strokes'
import type { SkiaRenderer } from './renderer'
import { boxShape, clipToShape, drawShape, withShape } from './shape'
import { strokeSavedGlyphs, wasLaidOutAgain } from './text/saved-glyphs'

const ORIGIN: Vector = { x: 0, y: 0 }

/** Text whose saved strokes go around its letters, which have to be drawn over them. */
function strokesFirst(node: SceneNode): boolean {
  return (
    node.type === 'TEXT' &&
    node.textPathData !== null &&
    node.strokeGeometry.length > 0 &&
    !!node.derivedTextGlyphs?.length
  )
}

/** A layer with its effects, fills and strokes, but neither its children nor its opacity. */
function drawShapeLayer(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  graph: SceneGraph
): void {
  const caster = { node, shape: shadowChild(node, graph) ?? node }
  const strokes = () => paintStrokes(r, canvas, node, graph, strokeLayer)
  drawEffectsBehind(r, canvas, caster)
  if (strokesFirst(node)) {
    strokes()
    drawFills(r, canvas, node, graph)
  } else if (wasLaidOutAgain(node)) {
    paintStrokes(r, canvas, node, graph, ({ stroke, color }) =>
      strokeSavedGlyphs(r, canvas, node, stroke, color)
    )
    drawFills(r, canvas, node, graph)
  } else {
    drawFills(r, canvas, node, graph)
    strokes()
  }
  drawEffectsInFront(r, canvas, caster)
}

/** The same, from the picture of the last time when effects make the layer slow to draw. */
function drawShapeOrPicture(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  graph: SceneGraph
): void {
  if (!node.effects.some(({ visible }) => visible)) {
    drawShapeLayer(r, canvas, node, graph)
    return
  }
  const picture = r.pictures.get(node.id, r.fontGeneration, () => {
    const heads = arrowCapOverflow(node.strokes, node.strokeCap, node.vectorNetwork)
    const reach = Math.max(effectReach(node), heads)
    const bounds = r.ck.LTRBRect(-reach, -reach, node.width + reach, node.height + reach)
    return {
      bounds,
      follows: shadowChild(node, graph)?.id,
      draw: (recording) => drawShapeLayer(r, recording, node, graph)
    }
  })
  canvas.drawPicture(picture)
}

/** Sections and component sets: a plate rounded by its one radius, without effects. */
function drawPlate(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  graph: SceneGraph,
  stroke: typeof strokeSection
): void {
  const plate = plateShape(node)
  paintFills(r, node.fills, node, graph, () => drawShape(canvas, plate, r.brushes.fill))
  paintStrokes(r, canvas, node, graph, stroke)
}

function drawOwnContent(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  graph: SceneGraph
): void {
  if (node.type === 'SECTION') drawPlate(r, canvas, node, graph, strokeSection)
  else if (node.type === 'COMPONENT_SET') drawPlate(r, canvas, node, graph, strokeComponentSet)
  else if (node.type === 'BOOLEAN_OPERATION') drawBooleanOperation(r, canvas, node, graph)
  else drawShapeOrPicture(r, canvas, node, graph)
}

/**
 * Children bottom first. An auto layout frame set to Figma's "First on top" draws them the other
 * way round, as its CSS does with `z-index`; a mask among them keeps the order it masks in.
 */
function drawOrder(graph: SceneGraph, node: SceneNode): string[] {
  const reversed = stacksFirstOnTop(node) && !node.childIds.some((id) => graph.getNode(id)?.isMask)
  return reversed ? node.childIds.toReversed() : node.childIds
}

const CLIPPING_TYPES = new Set<SceneNode['type']>(['FRAME', 'COMPONENT', 'INSTANCE'])

/** Draws a layer's children, whose parent's corner is `origin` in the coordinates drawn in. */
function drawChildren(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  origin: Vector
): void {
  // The operands of a boolean operation only show as its result.
  if (node.childIds.length === 0 || node.type === 'BOOLEAN_OPERATION') return
  canvas.save()
  if (node.clipsContent && CLIPPING_TYPES.has(node.type))
    withShape(boxShape(r.ck, node), (box) => clipToShape(r.ck, canvas, box))
  drawMasked(
    r,
    canvas,
    graph,
    drawOrder(graph, node),
    (child) => drawNode(r, canvas, graph, child, origin),
    (mask) => drawAsMask(r, canvas, graph, mask, origin)
  )
  canvas.restore()
}

/**
 * Draws what a mask masks with: itself and its layers, as in Figma, at full opacity and without
 * its blur.
 */
function drawAsMask(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  { x, y }: Vector
): void {
  canvas.save()
  canvas.translate(node.x, node.y)
  canvas.concat(nodeOrientationMatrix(node))
  drawOwnContent(r, canvas, node, graph)
  drawChildren(r, canvas, graph, node, { x: x + node.x, y: y + node.y })
  canvas.restore()
}

/** Everything a layer and the ones inside it draw, from the layer's own corner at `origin`. */
function subtreeBounds(
  r: SkiaRenderer,
  graph: SceneGraph,
  node: SceneNode,
  { x, y }: Vector
): Float32Array {
  const bounds = computeDescendantVisualBounds(
    [node.id],
    (id) => graph.getNode(id),
    (id) => graph.getAbsolutePosition(id)
  )
  if (!bounds) return r.ck.LTRBRect(0, 0, node.width, node.height)
  return r.ck.LTRBRect(bounds.minX - x, bounds.minY - y, bounds.maxX - x, bounds.maxY - y)
}

function drawNode(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  parent: Vector
): void {
  if (!node.visible || node.internalOnly || node.isMask || fontManager.isNodeBlocked(node.id)) return
  const { ck, brushes } = r
  const origin = { x: parent.x + node.x, y: parent.y + node.y }
  const depth = canvas.save()
  canvas.translate(node.x, node.y)
  if (node.opacity < 1 || blendsAsLayer(node.blendMode)) {
    const layer = { opacity: node.opacity, blend: skiaBlend(ck, node.blendMode) }
    canvas.saveLayer(brushes.layerWith(layer), subtreeBounds(r, graph, node, origin))
  }
  const through = layerFilter(r, node)
  if (through) {
    const { filter, padding } = through
    canvas.saveLayer(
      brushes.layerWith({ filter }),
      ck.LTRBRect(-padding, -padding, node.width + padding, node.height + padding)
    )
  }
  canvas.concat(nodeOrientationMatrix(node))
  drawOwnContent(r, canvas, node, graph)
  drawLayoutGrids(r, canvas, node)
  drawChildren(r, canvas, graph, node, origin)
  canvas.restoreToCount(depth)
  through?.release()
}

/** Draws a layer and everything in it. `parent` is where its parent's corner is on the page. */
export function renderNode(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  nodeId: string,
  { x = 0, y = 0 }: Partial<Vector> = ORIGIN
): void {
  const node = graph.getNode(nodeId)
  if (node) drawNode(r, canvas, graph, node, { x, y })
}

export function renderPage(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  pageId: string
): void {
  for (const id of graph.getNode(pageId)?.childIds ?? []) renderNode(r, canvas, graph, id)
}

import { stacksFirstOnTop, type SceneNode } from '@kalka/scene-graph'
import { arrowCapOverflow } from '@kalka/scene-graph/arrow-caps'
import { computeDescendantVisualBounds } from '@kalka/scene-graph/geometry'
import type { Vector } from '@kalka/scene-graph/primitives'

import { nodeOrientationMatrix } from '#core/geometry'
import { fontManager } from '#core/text/fonts'

import { drawBooleanOperation } from './boolean'
import type { Drawing, Studio } from './drawing'
import { drawEffectsBehind, drawEffectsInFront, effectReach, shadowChild } from './effects'
import { layerFilter } from './effects/layer'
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
import { boxShape, clipToShape, drawShape, withShape } from './shape'
import { strokeSavedGlyphs, wasLaidOutAgain } from './text/saved-glyphs'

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
function drawShapeLayer(on: Drawing, node: SceneNode): void {
  const caster = { ...on, node, shape: shadowChild(node, on.graph) ?? node }
  const strokes = () => paintStrokes(on, node, strokeLayer)
  drawEffectsBehind(caster)
  if (strokesFirst(node)) {
    strokes()
    drawFills(on, node)
  } else if (wasLaidOutAgain(node)) {
    paintStrokes(on, node, strokeSavedGlyphs)
    drawFills(on, node)
  } else {
    drawFills(on, node)
    strokes()
  }
  drawEffectsInFront(caster)
}

/** The same, from the picture of the last time when effects make the layer slow to draw. */
function drawShapeOrPicture(on: Drawing, node: SceneNode): void {
  if (!node.effects.some(({ visible }) => visible)) {
    drawShapeLayer(on, node)
    return
  }
  const { r, canvas, graph } = on
  const picture = r.pictures.get(node.id, r.fontGeneration, () => {
    const heads = arrowCapOverflow(node.strokes, node.strokeCap, node.vectorNetwork)
    const reach = Math.max(effectReach(node), heads)
    const bounds = r.ck.LTRBRect(-reach, -reach, node.width + reach, node.height + reach)
    return {
      bounds,
      follows: shadowChild(node, graph)?.id,
      draw: (recording) => drawShapeLayer({ ...on, canvas: recording }, node)
    }
  })
  canvas.drawPicture(picture)
}

/** Sections and component sets: a plate rounded by its one radius, without effects. */
function drawPlate(on: Drawing, node: SceneNode, stroke: typeof strokeSection): void {
  const plate = plateShape(node)
  paintFills(on, node, () => drawShape(on.canvas, plate, on.r.brushes.fill))
  paintStrokes(on, node, stroke)
}

function drawOwnContent(on: Drawing, node: SceneNode): void {
  if (node.type === 'SECTION') drawPlate(on, node, strokeSection)
  else if (node.type === 'COMPONENT_SET') drawPlate(on, node, strokeComponentSet)
  else if (node.type === 'BOOLEAN_OPERATION') drawBooleanOperation(on, node)
  else drawShapeOrPicture(on, node)
}

/**
 * Children bottom first. An auto layout frame set to Figma's "First on top" draws them the other
 * way round, as its CSS does with `z-index`; a mask among them keeps the order it masks in.
 */
function drawOrder({ graph }: Studio, node: SceneNode): string[] {
  const reversed = stacksFirstOnTop(node) && !node.childIds.some((id) => graph.getNode(id)?.isMask)
  return reversed ? node.childIds.toReversed() : node.childIds
}

const CLIPPING_TYPES = new Set<SceneNode['type']>(['FRAME', 'COMPONENT', 'INSTANCE'])

/** Draws a layer's children, whose parent's corner is `origin` in the coordinates drawn in. */
function drawChildren(on: Drawing, node: SceneNode, origin: Vector): void {
  // The operands of a boolean operation only show as its result.
  if (node.childIds.length === 0 || node.type === 'BOOLEAN_OPERATION') return
  const { r, canvas } = on
  canvas.save()
  if (node.clipsContent && CLIPPING_TYPES.has(node.type))
    withShape(boxShape(r.ck, node), (box) => clipToShape(r.ck, canvas, box))
  drawMasked(on, drawOrder(on, node), {
    layer: (child) => drawNode(on, child, origin),
    mask: (mask) => drawAsMask(on, mask, origin)
  })
  canvas.restore()
}

/**
 * Draws what a mask masks with: itself and its layers, as in Figma, at full opacity and without
 * its blur.
 */
function drawAsMask(on: Drawing, node: SceneNode, { x, y }: Vector): void {
  const { canvas } = on
  canvas.save()
  canvas.translate(node.x, node.y)
  canvas.concat(nodeOrientationMatrix(node))
  drawOwnContent(on, node)
  drawChildren(on, node, { x: x + node.x, y: y + node.y })
  canvas.restore()
}

/** Everything a layer and the ones inside it draw, from the layer's own corner at `origin`. */
function subtreeBounds({ r, graph }: Studio, node: SceneNode, { x, y }: Vector): Float32Array {
  const bounds = computeDescendantVisualBounds(
    [node.id],
    (id) => graph.getNode(id),
    (id) => graph.getAbsolutePosition(id)
  )
  if (!bounds) return r.ck.LTRBRect(0, 0, node.width, node.height)
  return r.ck.LTRBRect(bounds.minX - x, bounds.minY - y, bounds.maxX - x, bounds.maxY - y)
}

function drawNode(on: Drawing, node: SceneNode, parent: Vector): void {
  if (!node.visible || node.internalOnly || node.isMask || fontManager.isNodeBlocked(node.id))
    return
  const { r, canvas } = on
  const { ck, brushes } = r
  const origin = { x: parent.x + node.x, y: parent.y + node.y }
  const depth = canvas.save()
  canvas.translate(node.x, node.y)
  if (node.opacity < 1 || blendsAsLayer(node.blendMode)) {
    const layer = { opacity: node.opacity, blend: skiaBlend(ck, node.blendMode) }
    canvas.saveLayer(brushes.layerWith(layer), subtreeBounds(on, node, origin))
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
  drawOwnContent(on, node)
  drawLayoutGrids(r, canvas, node)
  drawChildren(on, node, origin)
  canvas.restoreToCount(depth)
  through?.release()
}

/** Draws a layer and everything in it. `parent` is where its parent's corner is on the page. */
export function renderNode(on: Drawing, nodeId: string, parent: Partial<Vector> = {}): void {
  const node = on.graph.getNode(nodeId)
  if (node) drawNode(on, node, { x: 0, y: 0, ...parent })
}

export function renderPage(on: Drawing, pageId: string): void {
  for (const id of on.graph.getNode(pageId)?.childIds ?? []) renderNode(on, id)
}

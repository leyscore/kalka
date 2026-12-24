import type { Rect, Vector } from '../primitives'
import type { Effect, Stroke, StrokeCap, VectorNetwork } from '../types'
import type { VisualBounds } from './extent'
import { computeBounds, Extent, intersectVisualBounds } from './extent'
import { effectOverflow, strokeOverflow } from './overflow'
import { geometryBlobBounds } from './path-blob'
import { degToRad, rotatePoint, turnedLayerBox, turningPoint } from './rotation'
import { strokeTipBounds, type TippedNode } from './stroke-tips'

type PositionOf = (id: string) => Vector

interface PaintedBox {
  id: string
  type?: string
  width: number
  height: number
  rotation?: number
  strokes?: Stroke[]
  strokeCap?: StrokeCap
  vectorNetwork?: VectorNetwork | null
  effects?: Effect[]
}

/** What a layer's painted area is measured from; a scene node has all of it. */
export interface VisualBoundsNode extends PaintedBox, TippedNode {
  flipX?: boolean
  flipY?: boolean
  fillGeometry?: Array<{ commandsBlob: Uint8Array }>
  strokeGeometry?: Array<{ commandsBlob: Uint8Array }>
  childIds?: string[]
  visible?: boolean
  clipsContent?: boolean
  fontSize?: number
  textDecoration?: string
  textUnderlineOffset?: number | null
  textDecorationThickness?: number | null
}

const CLIPPING_TYPES: ReadonlySet<string | undefined> = new Set(['FRAME', 'COMPONENT', 'INSTANCE'])
const DEFAULT_FONT_SIZE = 14

/** The box around the layers' own boxes, upright and without what they paint outside them. */
export function computeAbsoluteBounds(
  nodes: Iterable<{ id: string; width: number; height: number }>,
  getAbsolutePosition: PositionOf
): Rect {
  const boxes: Rect[] = []
  for (const { id, width, height } of nodes) {
    const { x, y } = getAbsolutePosition(id)
    boxes.push({ x, y, width, height })
  }
  return computeBounds(boxes)
}

function addPaintedBox(extent: Extent, node: PaintedBox, position: Vector): void {
  const box = turnedLayerBox(node, position)
  const stroke = strokeOverflow(node.strokes, node.strokeCap, node.vectorNetwork)
  const effect = effectOverflow(node.effects)
  extent.addEdges(
    box.left - stroke - effect.left,
    box.top - stroke - effect.top,
    box.right + stroke + effect.right,
    box.bottom + stroke + effect.bottom
  )
}

/** The box around the layers with their turns, strokes, arrowheads, shadows and blurs. */
export function computeVisualBounds(
  nodes: Iterable<PaintedBox>,
  getAbsolutePosition: PositionOf
): Rect {
  const extent = new Extent()
  for (const node of nodes) addPaintedBox(extent, node, getAbsolutePosition(node.id))
  return extent.toRect()
}

/** The canvas box around a rectangle of the layer's own space, flipped and turned with it. */
function placedBounds(node: VisualBoundsNode, local: Rect, position: Vector): VisualBounds {
  const { width, height, flipX, flipY } = node
  const rotation = node.rotation ?? 0
  const radians = degToRad(rotation)
  const pivot = turningPoint(node)
  const extent = new Extent()
  for (const localX of [local.x, local.x + local.width]) {
    for (const localY of [local.y, local.y + local.height]) {
      const x = flipX ? width - localX : localX
      const y = flipY ? height - localY : localY
      const placed = rotation === 0 ? { x, y } : rotatePoint(x, y, pivot.x, pivot.y, radians)
      extent.addPoint(placed.x, placed.y)
    }
  }
  const { minX, minY, maxX, maxY } = extent.toBounds()
  return {
    minX: position.x + minX,
    minY: position.y + minY,
    maxX: position.x + maxX,
    maxY: position.y + maxY
  }
}

/** The outlines a layer paints: its fills, and its strokes unless they all stay inside the box. */
function paintedOutlines(node: VisualBoundsNode): Rect | null {
  const fills = node.fillGeometry ?? []
  const strokesSpill = node.strokes?.some(({ visible, align }) => visible && align !== 'INSIDE')
  return geometryBlobBounds(strokesSpill ? [...fills, ...(node.strokeGeometry ?? [])] : fills)
}

/** How far a text's underline or strike-through may reach below its box. */
function decorationDrop(node: VisualBoundsNode): number {
  if (node.type !== 'TEXT' || !node.textDecoration || node.textDecoration === 'NONE') return 0
  const fontSize = node.fontSize ?? DEFAULT_FONT_SIZE
  const offset = node.textUnderlineOffset ?? fontSize * 0.18
  const thickness = node.textDecorationThickness ?? Math.max(1, fontSize / 16)
  return offset + thickness + fontSize * 0.35
}

/** The canvas area a layer paints, without its children. */
export function nodeVisualBounds(
  node: VisualBoundsNode,
  getAbsolutePosition: PositionOf
): VisualBounds {
  const position = getAbsolutePosition(node.id)
  const painted = computeVisualBounds([node], () => position)
  const extent = new Extent()
  extent.addEdges(painted.x, painted.y, painted.x + painted.width, painted.y + painted.height)
  const outlines = paintedOutlines(node)
  if (outlines) extent.addBounds(placedBounds(node, outlines, position))
  const tips = strokeTipBounds(node)
  if (tips) extent.addBounds(placedBounds(node, tips, position))
  const bounds = extent.toBounds()
  bounds.maxY += decorationDrop(node)
  return bounds
}

/**
 * The canvas area these layers paint with everything inside them, or null when nothing shows.
 * Hidden layers are skipped with their children, and a frame that clips hides what leaves its box.
 */
export function computeDescendantVisualBounds(
  nodeIds: string[],
  getNode: (id: string) => VisualBoundsNode | undefined,
  getAbsolutePosition: PositionOf
): VisualBounds | null {
  const extent = new Extent()

  const visit = (id: string, clip: VisualBounds | null): void => {
    const node = getNode(id)
    if (!node?.visible) return
    const own = nodeVisualBounds(node, getAbsolutePosition)
    const shown = clip ? intersectVisualBounds(own, clip) : own
    if (shown) extent.addBounds(shown)

    let childClip = clip
    if (node.clipsContent && CLIPPING_TYPES.has(node.type)) {
      const { x, y } = getAbsolutePosition(id)
      const box = { minX: x, minY: y, maxX: x + node.width, maxY: y + node.height }
      childClip = clip ? intersectVisualBounds(clip, box) : box
      if (!childClip) return
    }
    for (const childId of node.childIds ?? []) visit(childId, childClip)
  }

  for (const id of nodeIds) visit(id, null)
  return extent.isEmpty ? null : extent.toBounds()
}

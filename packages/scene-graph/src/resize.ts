import {
  copyDerivedGlyphs,
  copyGeometryPaths,
  copyStroke,
  copyStrokes,
  scaleGeometryPaths
} from './copy'
import type { Rect, Size, Vector } from './primitives'
import type { ConstraintType, SceneNode, VectorNetwork } from './types'
import { cloneVectorNetwork } from './vector-network'

/** What a layer draws at a fixed size, so has to be drawn again at the new one. */
type SizedGeometry = Pick<
  SceneNode,
  | 'vectorNetwork'
  | 'fillGeometry'
  | 'strokeGeometry'
  | 'derivedTextGlyphs'
  | 'strokes'
  | 'textPathData'
  | 'textPathBox'
>

/** A layer when the drag starts. Every step scales from it, so that rounding never adds up. */
export type ResizeSnapshot = SizedGeometry & Pick<SceneNode, keyof Rect | 'style'>

interface LayerReader {
  getNode(id: string): SceneNode | undefined
}

/** Groups and booleans have no layout: they scale what they hold. */
const SCALING_TYPES: ReadonlySet<string> = new Set(['GROUP', 'BOOLEAN_OPERATION'])
const RESIZING_TYPES: ReadonlySet<string> = new Set([
  ...SCALING_TYPES,
  'FRAME',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE'
])

type Span = [start: number, size: number]

/** Where a layer goes along one axis when its parent goes from one size to another. */
function constrain(
  [start, size]: Span,
  before: number,
  after: number,
  constraint: ConstraintType
): Span {
  const growth = after - before
  switch (constraint) {
    case 'MAX':
      return [start + growth, size]
    case 'CENTER':
      return [start + growth / 2, size]
    case 'STRETCH':
      return [start, Math.max(1, size + growth)]
    case 'SCALE': {
      if (before <= 0) return [start, size]
      const scale = after / before
      return [start * scale, Math.max(1, size * scale)]
    }
    default:
      return [start, size]
  }
}

/** The box of a layer in its resized parent, on whole pixels. */
export function constrainedChildRect(
  child: Rect,
  parentBefore: Size,
  parentAfter: Size,
  horizontal: ConstraintType,
  vertical: ConstraintType
): Rect {
  const [x, width] = constrain(
    [child.x, child.width],
    parentBefore.width,
    parentAfter.width,
    horizontal
  )
  const [y, height] = constrain(
    [child.y, child.height],
    parentBefore.height,
    parentAfter.height,
    vertical
  )
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height)
  }
}

export function scaledChildRect(child: Rect, parentBefore: Size, parentAfter: Size): Rect {
  return constrainedChildRect(child, parentBefore, parentAfter, 'SCALE', 'SCALE')
}

/** How much each axis grows, or null when it does not, or grows from nothing. */
function growthOf(before: Size, after: Size): Vector | null {
  if (before.width <= 0 || before.height <= 0) return null
  const growth = { x: after.width / before.width, y: after.height / before.height }
  return growth.x === 1 && growth.y === 1 ? null : growth
}

function scaleNetwork(network: VectorNetwork, growth: Vector): VectorNetwork {
  const scale = ({ x, y }: Vector): Vector => ({ x: x * growth.x, y: y * growth.y })
  return {
    vertices: network.vertices.map((vertex) => ({ ...vertex, ...scale(vertex) })),
    segments: network.segments.map((segment) => ({
      ...segment,
      tangentStart: scale(segment.tangentStart),
      tangentEnd: scale(segment.tangentEnd)
    })),
    regions: network.regions
  }
}

/** The network drawn at the new size, or null when it stays as it is. */
export function scaleVectorNetworkForResize(
  vectorNetwork: VectorNetwork | null,
  originalWidth: number,
  originalHeight: number,
  width: number,
  height: number
): VectorNetwork | null {
  const growth = growthOf({ width: originalWidth, height: originalHeight }, { width, height })
  return vectorNetwork && growth && scaleNetwork(vectorNetwork, growth)
}

export function createResizeSnapshot(node: SceneNode): ResizeSnapshot {
  const { x, y, width, height, vectorNetwork, textPathData, textPathBox } = node
  return {
    x,
    y,
    width,
    height,
    vectorNetwork: vectorNetwork && cloneVectorNetwork(vectorNetwork),
    fillGeometry: copyGeometryPaths(node.fillGeometry),
    strokeGeometry: copyGeometryPaths(node.strokeGeometry),
    derivedTextGlyphs: copyDerivedGlyphs(node.derivedTextGlyphs),
    strokes: copyStrokes(node.strokes),
    textPathData: textPathData && structuredClone(textPathData),
    textPathBox: textPathBox && { ...textPathBox },
    style: { ...node.style }
  }
}

/**
 * The letters of a text that runs along a path, and its box, which grow with it. Any other text is
 * laid out again instead, and drops its letters. A text can have kept its letters without the path
 * they ran along; they are turned then.
 */
function scaledPathText(
  { derivedTextGlyphs, textPathData, textPathBox }: SizedGeometry,
  growth: Vector
): Pick<Partial<SceneNode>, 'derivedTextGlyphs' | 'textPathBox'> {
  const glyphs = derivedTextGlyphs ?? []
  const isOnPath = textPathData || textPathBox || glyphs.some(({ rotation }) => !!rotation)
  if (glyphs.length === 0 || !isOnPath) return {}
  const scaled = (copyDerivedGlyphs(glyphs) ?? []).map((glyph) => ({
    ...glyph,
    x: glyph.x * growth.x,
    y: glyph.y * growth.y,
    scaleX: (glyph.scaleX ?? 1) * growth.x,
    scaleY: (glyph.scaleY ?? 1) * growth.y
  }))
  if (!textPathBox) return { derivedTextGlyphs: scaled }
  const box = {
    x: textPathBox.x * growth.x,
    y: textPathBox.y * growth.y,
    width: textPathBox.width * growth.x,
    height: textPathBox.height * growth.y
  }
  return { derivedTextGlyphs: scaled, textPathBox: box }
}

/** The changes that redraw a layer's own geometry at the new size; none when it stays the same. */
export function scaledGeometryChanges(
  original: SizedGeometry,
  originalWidth: number,
  originalHeight: number,
  width: number,
  height: number
): Partial<SceneNode> {
  const growth = growthOf({ width: originalWidth, height: originalHeight }, { width, height })
  if (!growth) return {}
  const changes: Partial<SceneNode> = scaledPathText(original, growth)
  const { vectorNetwork, fillGeometry, strokeGeometry, strokes } = original
  if (vectorNetwork) changes.vectorNetwork = scaleNetwork(vectorNetwork, growth)
  if (fillGeometry.length > 0) {
    changes.fillGeometry = scaleGeometryPaths(fillGeometry, growth.x, growth.y)
  }
  if (strokeGeometry.length > 0) {
    changes.strokeGeometry = scaleGeometryPaths(strokeGeometry, growth.x, growth.y)
  }
  if (strokes.length > 0) {
    // A stroke has one weight for both axes, so it takes their average.
    const thicker = (Math.abs(growth.x) + Math.abs(growth.y)) / 2
    changes.strokes = strokes.map((stroke) => ({
      ...copyStroke(stroke),
      weight: stroke.weight * thicker
    }))
  }
  return changes
}

function* layersIn(graph: LayerReader, parentId: string): Generator<SceneNode> {
  for (const id of graph.getNode(parentId)?.childIds ?? []) {
    const layer = graph.getNode(id)
    if (!layer) continue
    yield layer
    yield* layersIn(graph, id)
  }
}

/** Every layer that a resize of `rootId` can reach, as it is now; null when there are none. */
export function collectResizeDescendants(
  graph: LayerReader,
  rootId: string
): Map<string, ResizeSnapshot> | null {
  const root = graph.getNode(rootId)
  if (!root || !RESIZING_TYPES.has(root.type)) return null
  const snapshots = new Map<string, ResizeSnapshot>()
  for (const layer of layersIn(graph, rootId)) snapshots.set(layer.id, createResizeSnapshot(layer))
  return snapshots.size > 0 ? snapshots : null
}

/**
 * What becomes of the layers in `rootId` when it goes from one size to another: groups scale them,
 * frames follow their constraints, and layout places those in its flow, whose own layers then
 * follow the size it gave them.
 */
export function computeConstrainedResizeChanges(
  graph: LayerReader,
  rootId: string,
  rootBefore: Size,
  rootAfter: Size,
  originals: ReadonlyMap<string, ResizeSnapshot>
): Map<string, Partial<SceneNode>> {
  const changes = new Map<string, Partial<SceneNode>>()

  const resizeLayersOf = (parentId: string, before: Size, after: Size) => {
    const parent = graph.getNode(parentId)
    for (const id of parent?.childIds ?? []) {
      const original = originals.get(id)
      const layer = graph.getNode(id)
      if (!parent || !original || !layer) continue
      if (parent.layoutMode !== 'NONE' && layer.layoutPositioning !== 'ABSOLUTE') {
        resizeLayersOf(id, original, layer)
        continue
      }
      const { horizontalConstraint, verticalConstraint } = layer
      const scales = SCALING_TYPES.has(parent.type)
      const keepsPlace = horizontalConstraint === 'MIN' && verticalConstraint === 'MIN'
      // The browser lays it out again from its page's code, which its old box must not overwrite.
      if (layer.writtenElement !== null && keepsPlace && !scales) continue
      const box = scales
        ? scaledChildRect(original, before, after)
        : constrainedChildRect(original, before, after, horizontalConstraint, verticalConstraint)
      const { width, height } = original
      const geometry = scaledGeometryChanges(original, width, height, box.width, box.height)
      changes.set(id, { ...box, ...geometry })
      // A layer with a layout has the size that this gave it, which can hug what it holds.
      resizeLayersOf(id, original, layer.layoutMode === 'NONE' ? box : layer)
    }
  }

  resizeLayersOf(rootId, rootBefore, rootAfter)
  return changes
}

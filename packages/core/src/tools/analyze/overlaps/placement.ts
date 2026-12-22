import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { getNodeLocalMatrix, getWorldMatrix } from '@kalka/scene-graph/coordinate'
import {
  clipPolygon,
  effectOverflow,
  geometryBlobBounds,
  strokeOverflow,
  unionVisualBounds,
  type VisualBounds
} from '@kalka/scene-graph/geometry'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

const CLIPPING_TYPES: ReadonlySet<SceneNode['type']> = new Set(['FRAME', 'COMPONENT', 'INSTANCE'])

/** The part of a layer that shows on the canvas. */
export interface VisibleArea {
  bounds: VisualBounds
  area: number
}

/** A layer with everything it inherits from the layers around it. */
export interface PlacedLayer {
  node: SceneNode
  /** `null` for the top layers of the page. */
  parent: PlacedLayer | null
  /** Place in the page read top to bottom, a parent just before its children. */
  order: number
  /** `order` of the last layer inside this one, its own when it has none. */
  lastInside: number
  hidden: boolean
  locked: boolean
  matrix: Mat3
  /** Outlines of the frames that cut this layer off, innermost first. */
  clips: Vector[][]
  /** What shows, filled in by `visibleArea` the first time it is asked for. */
  shown?: VisibleArea
}

/** Every layer of a page, placed in one walk from the page down. */
export function placeLayers(graph: SceneGraph, page: SceneNode): PlacedLayer[] {
  const placed: PlacedLayer[] = []

  const visit = (node: SceneNode, parent: PlacedLayer | null, around: Surroundings) => {
    const matrix = Matrix.multiply(around.matrix, getNodeLocalMatrix(node))
    const layer: PlacedLayer = {
      node,
      parent,
      order: placed.length,
      lastInside: placed.length,
      hidden: around.hidden || !node.visible,
      locked: around.locked || node.locked,
      matrix,
      clips: around.clips
    }
    placed.push(layer)
    if (node.childIds.length === 0) return

    const cuts = node.clipsContent && CLIPPING_TYPES.has(node.type)
    const outline = { x: 0, y: 0, width: node.width, height: node.height }
    const inside = cuts
      ? { ...layer, clips: [mappedCorners(matrix, outline), ...layer.clips] }
      : layer
    for (const child of graph.getChildren(node.id)) visit(child, layer, inside)
    layer.lastInside = placed.length - 1
  }

  const surroundings = surroundingsOfPage(graph, page)
  for (const node of graph.getChildren(page.id)) visit(node, null, surroundings)
  return placed
}

type Surroundings = Pick<PlacedLayer, 'hidden' | 'locked' | 'matrix' | 'clips'>

function surroundingsOfPage(graph: SceneGraph, page: SceneNode): Surroundings {
  const root = page.parentId ? graph.getNode(page.parentId) : undefined
  return {
    hidden: !page.visible || root?.visible === false,
    locked: page.locked || root?.locked === true,
    matrix: getWorldMatrix(page, graph),
    clips: []
  }
}

export function isInside(layer: PlacedLayer, outer: PlacedLayer): boolean {
  return layer.order > outer.order && layer.order <= outer.lastInside
}

export function areaOf({ minX, minY, maxX, maxY }: VisualBounds): number {
  return maxX > minX && maxY > minY ? (maxX - minX) * (maxY - minY) : 0
}

/** What of the layer shows: its painted bounds, cut by each frame that clips it. */
export function visibleArea(layer: PlacedLayer): VisibleArea {
  layer.shown ??= measureVisibleArea(layer)
  return layer.shown
}

function measureVisibleArea(layer: PlacedLayer): VisibleArea {
  const painted = paintedBounds(layer)
  if (layer.clips.length === 0) return { bounds: painted, area: areaOf(painted) }

  // The shape stays a polygon from one frame to the next. As a box, it would get back the corners
  // that a rotated inner frame had already cut off.
  let shape: Vector[] | null = [
    { x: painted.minX, y: painted.minY },
    { x: painted.maxX, y: painted.minY },
    { x: painted.maxX, y: painted.maxY },
    { x: painted.minX, y: painted.maxY }
  ]
  for (const clip of layer.clips) {
    shape = clipPolygon(shape, clip)
    if (!shape) return { bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 }, area: 0 }
  }
  const bounds = boundsAround(shape)
  return { bounds, area: areaOf(bounds) }
}

/** Canvas bounds of all that the layer paints: box, strokes, effects, paths, and underline. */
function paintedBounds({ node, matrix }: PlacedLayer): VisualBounds {
  // Strokes turn with the layer, so they widen its box before the matrix applies.
  const stroke = strokeOverflow(node.strokes, node.strokeCap, node.vectorNetwork)
  const box = boundsAround(
    mappedCorners(matrix, {
      x: -stroke,
      y: -stroke,
      width: node.width + 2 * stroke,
      height: node.height + 2 * stroke
    })
  )

  // Shadows and blurs spread along the canvas axes, whatever the rotation.
  const spread = effectOverflow(node.effects)
  const withEffects = {
    minX: box.minX - spread.left,
    minY: box.minY - spread.top,
    maxX: box.maxX + spread.right,
    maxY: box.maxY + spread.bottom
  }

  const paths = geometryBlobBounds(paintedPaths(node))
  const bounds = paths
    ? (unionVisualBounds(withEffects, boundsAround(mappedCorners(matrix, paths))) ?? withEffects)
    : withEffects
  return { ...bounds, maxY: bounds.maxY + underlineDepth(node) }
}

function paintedPaths(node: SceneNode): SceneNode['fillGeometry'] {
  const strokesShow = node.strokes.some(({ visible, align }) => visible && align !== 'INSIDE')
  return strokesShow ? [...node.fillGeometry, ...node.strokeGeometry] : node.fillGeometry
}

/** How far a text decoration may hang below the text box, estimated from the font size. */
function underlineDepth(node: SceneNode): number {
  if (node.type !== 'TEXT' || node.textDecoration === 'NONE') return 0
  const offset = node.textUnderlineOffset ?? node.fontSize * 0.18
  const thickness = node.textDecorationThickness ?? Math.max(1, node.fontSize / 16)
  return offset + thickness + node.fontSize * 0.35
}

/** The four corners of a box of the layer, clockwise, where they land on the canvas. */
function mappedCorners(matrix: Mat3, { x, y, width, height }: Rect): Vector[] {
  const right = x + width
  const bottom = y + height
  const mapped = Matrix.mapPoints(matrix, [x, y, right, y, right, bottom, x, bottom])
  return [0, 2, 4, 6].map((at) => ({ x: mapped[at], y: mapped[at + 1] }))
}

function boundsAround(points: readonly Vector[]): VisualBounds {
  const across = points.map((point) => point.x)
  const down = points.map((point) => point.y)
  return {
    minX: Math.min(...across),
    minY: Math.min(...down),
    maxX: Math.max(...across),
    maxY: Math.max(...down)
  }
}

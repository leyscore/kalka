import type { SceneNode } from './'
import { Extent, rotatedBBox } from './geometry'
import type { Rect } from './primitives'

const DEFAULT_SNAP_THRESHOLD = 5

/** A line to draw where two layers align, along the other axis from `from` to `to`. */
export interface SnapGuide {
  axis: 'x' | 'y'
  position: number
  from: number
  to: number
}

export interface SnapResult {
  dx: number
  dy: number
  guides: SnapGuide[]
}

type Edges = ReturnType<typeof rotatedBBox>

function edgesOf({ x, y, width, height, rotation }: SceneNode): Edges {
  return rotatedBBox(x, y, width, height, rotation)
}

/** How far to move for each pair of edges, or both centers, to meet on an axis. */
function alignments(moving: Edges, target: Edges, axis: SnapGuide['axis']) {
  const [start, end, center] =
    axis === 'x' ? (['left', 'right', 'centerX'] as const) : (['top', 'bottom', 'centerY'] as const)
  const pairs = [
    [start, start],
    [start, end],
    [end, start],
    [end, end],
    [center, center]
  ] as const
  return pairs.map(([own, other]) => ({
    position: target[other],
    offset: target[other] - moving[own]
  }))
}

/** The shortest move that aligns with a target; the first one found wins a tie. */
function nearestOffset(
  moving: Edges,
  targets: Edges[],
  axis: SnapGuide['axis'],
  threshold: number
): number | null {
  let nearest: number | null = null
  for (const target of targets) {
    for (const { offset } of alignments(moving, target, axis)) {
      if (Math.abs(offset) < Math.abs(nearest ?? threshold)) nearest = offset
    }
  }
  return nearest
}

/**
 * Snaps a moving box to the edges and centers of the other layers: on each axis, the shortest move
 * under the threshold, with a guide for every alignment it is as far from.
 */
export function computeSnap(
  movingIds: Set<string>,
  movingBounds: Rect,
  allNodes: SceneNode[],
  threshold = DEFAULT_SNAP_THRESHOLD
): SnapResult {
  const moving = rotatedBBox(
    movingBounds.x,
    movingBounds.y,
    movingBounds.width,
    movingBounds.height,
    0
  )
  const targets = allNodes.filter(({ id }) => !movingIds.has(id)).map(edgesOf)
  const offsets = {
    x: nearestOffset(moving, targets, 'x', threshold),
    y: nearestOffset(moving, targets, 'y', threshold)
  }

  const guides: SnapGuide[] = []
  const addGuides = (target: Edges, axis: SnapGuide['axis'], from: number, to: number) => {
    const nearest = offsets[axis]
    if (nearest === null) return
    for (const { offset, position } of alignments(moving, target, axis)) {
      if (Math.abs(offset) === Math.abs(nearest)) guides.push({ axis, position, from, to })
    }
  }
  for (const target of targets) {
    const around = new Extent()
    around.addEdges(moving.left, moving.top, moving.right, moving.bottom)
    around.addEdges(target.left, target.top, target.right, target.bottom)
    const { minX, minY, maxX, maxY } = around.toBounds()
    addGuides(target, 'x', minY, maxY)
    addGuides(target, 'y', minX, maxX)
  }
  return { dx: offsets.x ?? 0, dy: offsets.y ?? 0, guides }
}

export function computeSelectionBounds(nodes: SceneNode[]): Rect | null {
  if (nodes.length === 0) return null
  const extent = new Extent()
  for (const { left, top, right, bottom } of nodes.map(edgesOf)) {
    extent.addEdges(left, top, right, bottom)
  }
  return extent.toRect()
}

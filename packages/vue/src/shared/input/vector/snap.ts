import type { Editor } from '@kalka/core/editor'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import { explicitSnapTargets } from '#vue/shared/input/explicit-snap-targets'
import { resolveObjectPixelSnap, type GeometrySnapTarget } from '#vue/shared/input/snap'
import { siblingTargets } from '#vue/shared/input/snap/surroundings'
import type { DragEditNode } from '#vue/shared/input/types'
import type { NodeEditState } from '#vue/shared/input/vector/state'

/** The box around the dragged points once they have moved. */
function draggedBounds(drag: DragEditNode, dx: number, dy: number): Rect | null {
  const points = [...drag.origPositions.values()]
  if (points.length === 0) return null
  const xs = points.map((point) => point.x)
  const ys = points.map((point) => point.y)
  const [left, top] = [Math.min(...xs), Math.min(...ys)]
  return {
    x: left + dx,
    y: top + dy,
    width: Math.max(...xs) - left,
    height: Math.max(...ys) - top
  }
}

/** The lines through the points of the path that stay put. */
function pointLines(
  { vertices }: NodeEditState,
  moving: ReadonlyMap<number, Vector>
): GeometrySnapTarget[] {
  return vertices.flatMap(({ x, y }, index) =>
    moving.has(index)
      ? []
      : [
          { kind: 'geometry', axis: 'x', position: x, from: y, to: y },
          { kind: 'geometry', axis: 'y', position: y, from: x, to: x }
        ]
  )
}

/** Where dragged points land: on another point of the path, a guide, a nearby layer or a pixel. */
export function applyNodeEditSnap(
  drag: DragEditNode,
  dx: number,
  dy: number,
  editor: Editor,
  editState: NodeEditState
): Vector {
  const edited = editor.graph.getNode(editState.nodeId)
  const bounds = edited && draggedBounds(drag, dx, dy)
  if (!bounds) {
    editor.setSnapGuides([])
    return { x: dx, y: dy }
  }

  const parentId = edited.parentId ?? editor.state.currentPageId
  const moving = new Set([edited.id])
  const { correction, guides } = resolveObjectPixelSnap(
    moving,
    bounds,
    siblingTargets(parentId, editor, moving),
    editor,
    explicitSnapTargets(parentId, editor),
    editor.state.snappingPreferences.geometry ? pointLines(editState, drag.origPositions) : []
  )
  editor.setSnapGuides(guides)
  return { x: dx + correction.x, y: dy + correction.y }
}

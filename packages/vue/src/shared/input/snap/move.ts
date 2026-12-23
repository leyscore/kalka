import type { Editor } from '@kalka/core/editor'
import { drawnLayers } from '@kalka/scene-graph'
import { getAxisAlignedWorldBounds } from '@kalka/scene-graph/coordinate'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import { resolveObjectPixelSnap, worldDeltaToParentLocal } from '#vue/shared/input/snap'
import { surroundingsOf } from '#vue/shared/input/snap/surroundings'
import type { DragMove } from '#vue/shared/input/types'

/** The box around the layers of each drag at its press; their sizes stay while it goes on. */
const pressedBoxes = new WeakMap<DragMove, { count: number; box: Rect | null }>()

function pressedBounds(drag: DragMove, editor: Editor): Rect | null {
  const { graph } = editor
  const drawn = drawnLayers(graph)
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
  for (const [id, pressed] of drag.originals) {
    const node = graph.getNode(id)
    if (!node) continue
    const { x, y, width, height } = getAxisAlignedWorldBounds(
      { ...node, x: pressed.x, y: pressed.y },
      drawn
    )
    box.left = Math.min(box.left, x)
    box.top = Math.min(box.top, y)
    box.right = Math.max(box.right, x + width)
    box.bottom = Math.max(box.bottom, y + height)
  }
  if (box.left > box.right) return null
  return { x: box.left, y: box.top, width: box.right - box.left, height: box.bottom - box.top }
}

/** The box on the canvas around the dragged layers, `delta` away from where they were pressed. */
function movedBounds(drag: DragMove, delta: Vector, editor: Editor): Rect | null {
  const count = drag.originals.size
  let pressed = pressedBoxes.get(drag)
  if (pressed?.count !== count) {
    pressed = { count, box: pressedBounds(drag, editor) }
    pressedBoxes.set(drag, pressed)
  }
  const { box } = pressed
  return box && { ...box, x: box.x + delta.x, y: box.y + delta.y }
}

function dragParentId(drag: DragMove, editor: Editor): string {
  const [first] = drag.originals.keys()
  return editor.graph.getNode(first)?.parentId ?? editor.state.currentPageId
}

/**
 * Where a move on the canvas takes the dragged layers, along the axes of the layer
 * that holds them: the move itself, plus what lands them on a layer, a guide or the pixel grid.
 */
export function applyMoveSnap(
  drag: DragMove,
  travelled: Vector,
  editor: Editor,
  disableSnapping = false
): Vector {
  const parentId = dragParentId(drag, editor)
  const delta = worldDeltaToParentLocal(travelled, parentId, editor)
  const bounds = disableSnapping ? null : movedBounds(drag, travelled, editor)
  if (!bounds) {
    editor.setSnapGuides([])
    return delta
  }

  // An instance moved for a layer inside it is dragged without being selected.
  const moving = new Set([...editor.state.selectedIds, ...drag.originals.keys()])
  const { layers, lines } = surroundingsOf(drag, parentId, editor, moving)
  const snap = resolveObjectPixelSnap(moving, bounds, layers, editor, lines)
  editor.setSnapGuides(snap.guides)
  const landing = worldDeltaToParentLocal(snap.correction, parentId, editor)
  return { x: delta.x + landing.x, y: delta.y + landing.y }
}

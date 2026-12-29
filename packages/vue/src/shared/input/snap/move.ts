import { pixelGridVisible } from '@kalka/core/canvas'
import type { Editor } from '@kalka/core/editor'
import { drawnLayers } from '@kalka/scene-graph'
import { getAxisAlignedWorldBounds } from '@kalka/scene-graph/coordinate'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import {
  resolveObjectPixelSnap,
  worldDeltaToParentLocal,
  type PixelGridAxes
} from '#vue/shared/input/snap'
import { surroundingsOf } from '#vue/shared/input/snap/surroundings'
import type { DragMove } from '#vue/shared/input/types'

/** How far from a whole pixel a place still counts as on the pixel grid. */
const ON_GRID = 0.005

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

/** The box on the canvas around the dragged layers, where they were pressed. */
function pressedBox(drag: DragMove, editor: Editor): Rect | null {
  const count = drag.originals.size
  let pressed = pressedBoxes.get(drag)
  if (pressed?.count !== count) {
    pressed = { count, box: pressedBounds(drag, editor) }
    pressedBoxes.set(drag, pressed)
  }
  return pressed.box
}

/**
 * The axes on which a move lands on whole pixels: both, until the view is close enough to show the
 * pixel grid. From there on, layers pressed off the grid can be moved by a fraction of a pixel.
 */
function gridAxes({ x, y }: Rect, { state }: Editor): PixelGridAxes {
  const pixelRatio = typeof devicePixelRatio === 'undefined' ? 1 : devicePixelRatio
  const fine = pixelGridVisible(state.zoom, pixelRatio)
  const lands = (place: number) => !fine || Math.abs(place - Math.round(place)) <= ON_GRID
  return { x: lands(x), y: lands(y) }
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
  const pressed = disableSnapping ? null : pressedBox(drag, editor)
  if (!pressed) {
    editor.setSnapGuides([])
    return delta
  }

  const bounds = { ...pressed, x: pressed.x + travelled.x, y: pressed.y + travelled.y }
  // An instance moved for a layer inside it is dragged without being selected.
  const moving = new Set([...editor.state.selectedIds, ...drag.originals.keys()])
  const { layers, lines } = surroundingsOf(drag, parentId, editor, moving)
  const snap = resolveObjectPixelSnap(
    moving,
    bounds,
    layers,
    editor,
    lines,
    [],
    gridAxes(pressed, editor)
  )
  editor.setSnapGuides(snap.guides)
  const landing = worldDeltaToParentLocal(snap.correction, parentId, editor)
  return { x: delta.x + landing.x, y: delta.y + landing.y }
}

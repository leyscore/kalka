import type { Editor } from '@kalka/core/editor'
import type { Vector } from '@kalka/scene-graph/primitives'

import type { DragPen } from '#vue/shared/input/types'

type PenState = NonNullable<Editor['state']['penState']>

/** Document units the pointer travels before a press pulls handles out of the point. */
const PULL_START = 2

/** A press of the Pen tool: the point is down, and dragging pulls its handles out. */
export function createPenDrag(x: number, y: number): DragPen {
  return { type: 'pen-drag', start: { x, y }, pulls: 'mirrored', keptHandle: null, carried: null }
}

/** The point being drawn: the last one, or the first while the press closes the path on it. */
function drawnPoint({ vertices, pendingClose }: PenState): Vector {
  return vertices[pendingClose && vertices.length > 2 ? 0 : vertices.length - 1]
}

/** The first point's handle inside the path, which closing the path on it leaves alone. */
function closingHandle({ pendingClose, segments: [first] }: PenState): Vector | null {
  if (!pendingClose) return null
  if (first.start === 0) return first.tangentStart
  return first.end === 0 ? first.tangentEnd : null
}

function heldPull({ altKey, ctrlKey, metaKey }: MouseEvent): DragPen['pulls'] {
  if (metaKey || ctrlKey) return 'aligned'
  return altKey ? 'alone' : 'mirrored'
}

/** Moves the point under the pointer while Space is held, instead of its handles. */
function carryPoint(d: DragPen, cx: number, cy: number, { x, y }: Vector, editor: Editor) {
  d.carried ??= { pointer: { x: cx, y: cy }, point: { x, y } }
  const { pointer, point } = d.carried
  editor.penSetKnotPosition(point.x + cx - pointer.x, point.y + cy - pointer.y)
}

/** Lets the point go where Space left it; its handles are pulled from there on. */
function dropPoint(d: DragPen, at: Vector) {
  if (!d.carried) return
  const { point } = d.carried
  d.start = { x: d.start.x + at.x - point.x, y: d.start.y + at.y - point.y }
  d.carried = null
}

/** The handle opposite the pulled one, kept as it is from when the key went down. */
function keepOpposite(d: DragPen, pulls: DragPen['pulls'], pen: PenState) {
  if (pulls === d.pulls) return
  d.pulls = pulls
  if (pulls === 'mirrored') {
    d.keptHandle = null
    return
  }
  const kept = closingHandle(pen) ?? pen.segments.at(-1)?.tangentEnd
  d.keptHandle ??= kept ? { x: kept.x, y: kept.y } : null
}

export function handlePenDragMove(
  d: DragPen,
  cx: number,
  cy: number,
  spaceHeld: boolean,
  event: MouseEvent,
  editor: Editor
) {
  const pen = editor.state.penState
  if (!pen) return
  const point = drawnPoint(pen)
  if (spaceHeld) {
    carryPoint(d, cx, cy, point, editor)
    return
  }
  dropPoint(d, point)

  const pulled = { x: cx - d.start.x, y: cy - d.start.y }
  if (Math.hypot(pulled.x, pulled.y) <= PULL_START) return
  keepOpposite(d, heldPull(event), pen)
  if (d.pulls !== 'mirrored') {
    editor.penSetDragTangent(pulled.x, pulled.y, {
      keepOpposite: true,
      constrainToOpposite: d.pulls === 'aligned',
      oppositeTangent: d.keptHandle
    })
  } else if (pen.pendingClose) {
    const oppositeTangent = closingHandle(pen)
    editor.penSetDragTangent(pulled.x, pulled.y, { keepOpposite: true, oppositeTangent })
  } else {
    editor.penSetDragTangent(pulled.x, pulled.y)
  }
}

/** Ends the press; on the first point, it closes the path. */
export function releasePenDrag(editor: Editor) {
  if (editor.state.penState?.pendingClose) editor.penCommit(true)
}

import type { Editor } from '@kalka/core/editor'
import type { VectorSegment } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

import type { DragBendHandle } from '#vue/shared/input/types'
import {
  getNodeEditState,
  nodeEditMethods,
  type NodeEditState,
  type TangentHandle
} from '#vue/shared/input/vector/state'

/** Document units a press travels before it bends the point, and the moves that say which way. */
const BEND_START = 2
const AIMING_MOVES = 3
/** Shorter than this, a vector has no direction. */
const NO_LENGTH = 1e-6

function unit({ x, y }: Vector): Vector | null {
  const length = Math.hypot(x, y)
  return length < NO_LENGTH ? null : { x: x / length, y: y / length }
}

/** The end of a segment at a point, and the way the path leaves the point there. */
function leaves(
  { start, end, tangentStart, tangentEnd }: VectorSegment,
  vertexIndex: number,
  vertices: readonly Vector[]
): { tangentField: TangentHandle['tangentField']; way: Vector | null } | null {
  if (start !== vertexIndex && end !== vertexIndex) return null
  const isStart = start === vertexIndex
  const from = vertices[vertexIndex]
  const to = vertices[isStart ? end : start]
  return {
    tangentField: isStart ? 'tangentStart' : 'tangentEnd',
    // Without a handle, the segment leaves straight towards its other end.
    way: unit(isStart ? tangentStart : tangentEnd) ?? unit({ x: to.x - from.x, y: to.y - from.y })
  }
}

/** The handle of a point that lies closest to the way the drag went. */
function aimedHandle(
  { vertices, segments }: NodeEditState,
  vertexIndex: number,
  moves: readonly Vector[]
): TangentHandle | null {
  const vertex = vertices.at(vertexIndex)
  if (!vertex) return null
  const aim = { x: 0, y: 0 }
  for (const { x, y } of moves) {
    aim.x += x - vertex.x
    aim.y += y - vertex.y
  }
  const aimed = unit(aim)
  if (!aimed) return null

  let closest: TangentHandle | null = null
  let closeness = -Infinity
  for (const [segmentIndex, segment] of segments.entries()) {
    const left = leaves(segment, vertexIndex, vertices)
    if (!left?.way) continue
    const along = left.way.x * aimed.x + left.way.y * aimed.y
    if (along <= closeness) continue
    closeness = along
    closest = { segmentIndex, tangentField: left.tangentField }
  }
  return closest
}

/**
 * Pulls a handle out of a point pressed with Cmd or Ctrl. The first moves choose the segment it
 * bends, and Alt when they start leaves the handle on the other side alone.
 */
export function handleBendHandleMove(
  d: DragBendHandle,
  cx: number,
  cy: number,
  event: MouseEvent,
  editor: Editor
) {
  const dx = cx - d.startX
  const dy = cy - d.startY
  if (Math.hypot(dx, dy) < BEND_START) return
  d.lockedMode ??= event.altKey ? 'independent' : 'symmetric'
  if (d.dragSamples.length < AIMING_MOVES) d.dragSamples.push({ x: cx, y: cy })
  if (!d.target && d.dragSamples.length === AIMING_MOVES) {
    const state = getNodeEditState(editor)
    d.target = state && aimedHandle(state, d.vertexIndex, d.dragSamples)
  }
  if (!d.target) return
  const { segmentIndex, tangentField } = d.target
  const alone = d.lockedMode === 'independent'
  nodeEditMethods(editor).nodeEditBendHandle?.(
    d.vertexIndex,
    dx,
    dy,
    alone,
    segmentIndex,
    tangentField
  )
}

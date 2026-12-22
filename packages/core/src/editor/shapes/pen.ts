import type { VectorSegment } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

import type { EditorContext, EditorState } from '#core/editor/types'

import { createDrawnPath, DRAWN_STROKE, type CreateShape } from './draw-path'

type PenPath = NonNullable<EditorState['penState']>

export interface PenDragOptions {
  /** Leave the point's other handle where it is, as Option/Alt does. */
  keepOpposite?: boolean
  /** Keep the dragged handle in line with the other one, whatever its length. */
  constrainToOpposite?: boolean
  oppositeTangent?: Vector | null
}

const noTangent = (): Vector => ({ x: 0, y: 0 })

/** The part of a handle's drag that lies in line with the opposite handle, beyond the point. */
function inLineWith(opposite: Vector, handle: Vector): Vector {
  const length = Math.hypot(opposite.x, opposite.y)
  if (length <= 1e-6) return handle
  const towards = { x: -opposite.x / length, y: -opposite.y / length }
  const reach = Math.max(0, handle.x * towards.x + handle.y * towards.y)
  return { x: towards.x * reach, y: towards.y * reach }
}

/** Whether the pointer is down on the path's first point, about to close it. */
const isClosing = (path: PenPath) => !!path.pendingClose && path.vertices.length > 2

/** The point being placed or dragged: the last one, or the first when closing the path on it. */
const anchorOf = (path: PenPath) => path.vertices[isClosing(path) ? 0 : path.vertices.length - 1]

/** Gives the handle to the end of the drawn segment that meets the point being dragged. */
function setDrawnHandle(path: PenPath, handle: Vector) {
  if (!isClosing(path)) {
    const last = path.segments.at(-1)
    if (last) last.tangentEnd = { ...handle }
    return
  }
  const first: VectorSegment | undefined = path.segments.at(0)
  if (first?.start === 0) first.tangentStart = { ...handle }
  else if (first?.end === 0) first.tangentEnd = { ...handle }
}

/** The pen: points placed one by one, each bent by dragging before the pointer lifts. */
export function createPenActions(ctx: EditorContext, createShape: CreateShape) {
  /** Changes the path being drawn, if there is one. */
  function changePath(change: (path: PenPath) => void) {
    const path = ctx.state.penState
    if (!path) return
    change(path)
    ctx.requestRender()
  }

  function leavePath() {
    ctx.state.penState = null
    ctx.state.penCursorX = null
    ctx.state.penCursorY = null
  }

  function penAddVertex(x: number, y: number) {
    ctx.state.penState ??= {
      vertices: [],
      segments: [],
      dragTangent: null,
      oppositeDragTangent: null,
      closingToFirst: false
    }
    changePath((path) => {
      const end = path.vertices.push({ x, y }) - 1
      if (end > 0) {
        const tangentStart = path.dragTangent ?? noTangent()
        path.segments.push({ start: end - 1, end, tangentStart, tangentEnd: noTangent() })
      }
      path.dragTangent = null
      path.oppositeDragTangent = null
      path.pendingClose = false
    })
  }

  /**
   * Bends the point being placed: (tx, ty) is the handle under the pointer, which the next
   * segment leaves along. The handle opposite mirrors it unless it is kept.
   */
  function penSetDragTangent(tx: number, ty: number, options: PenDragOptions = {}) {
    changePath((path) => {
      const drawn = path.segments.at(-1)?.tangentEnd
      const opposite = options.oppositeTangent ??
        path.oppositeDragTangent ??
        drawn ?? { x: -tx, y: -ty }
      const inLine = options.constrainToOpposite === true
      const handle = inLine ? inLineWith(opposite, { x: tx, y: ty }) : { x: tx, y: ty }
      const keep = options.keepOpposite ?? isClosing(path)
      const other = keep ? { x: opposite.x, y: opposite.y } : { x: -handle.x, y: -handle.y }
      path.dragTangent = handle
      path.oppositeDragTangent = other
      setDrawnHandle(path, other)
      const kept = inLine ? 'ANGLE' : 'NONE'
      anchorOf(path).handleMirroring = keep ? kept : 'ANGLE_AND_LENGTH'
    })
  }

  function penSetClosingToFirst(closing: boolean) {
    changePath((path) => {
      path.closingToFirst = closing
    })
  }

  function penSetPendingClose(closing: boolean) {
    if (!ctx.state.penState) return
    ctx.state.penState.pendingClose = closing
    ctx.requestRepaint()
  }

  function penSetKnotPosition(x: number, y: number) {
    changePath((path) => {
      Object.assign(anchorOf(path), { x, y })
    })
  }

  /** Ends the path, closed or open, as a layer; a single point leaves nothing. */
  function penCommit(closed: boolean) {
    const path = ctx.state.penState
    leavePath()
    if (!path || path.vertices.length < 2) return
    const { vertices, dragTangent } = path
    const segments = [...path.segments]
    if (closed && isClosing(path)) {
      const tangentEnd = dragTangent ?? noTangent()
      segments.push({ start: vertices.length - 1, end: 0, tangentStart: noTangent(), tangentEnd })
    }
    const loop = [...segments.keys()]
    const id = createDrawnPath(
      createShape,
      {
        vertices,
        segments,
        regions: closed ? [{ windingRule: 'NONZERO', loops: [loop] }] : []
      },
      { fills: path.resumedFills ?? [], strokes: path.resumedStrokes ?? [DRAWN_STROKE] }
    )
    ctx.setSelectedIds(new Set([id]))
    ctx.setActiveTool('SELECT')
    ctx.requestRender()
  }

  function penCancel() {
    leavePath()
    ctx.setActiveTool('SELECT')
    ctx.requestRender()
  }

  return {
    penAddVertex,
    penSetDragTangent,
    penSetClosingToFirst,
    penSetPendingClose,
    penSetKnotPosition,
    penCommit,
    penCancel
  }
}

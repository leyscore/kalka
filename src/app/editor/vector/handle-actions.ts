import type { Editor } from '@kalka/core/editor'
import { findAllHandles, findOppositeHandle, mirrorHandle } from '@kalka/core/vector'
import type { VectorVertex } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

import { alignedWithOpposite, smoothVertexTangents } from './handles'
import { rememberShape } from './session'
import type { HandleInfo, NodeEditState, TangentField } from './types'

/** Keys held while a handle is dragged. */
interface HandleDragOptions {
  /** Moves this handle alone from now on. */
  breakMirroring?: boolean
  /** Keeps the handle in line with the one across the point. */
  continuous?: boolean
  /** The caller already holds the handle to its direction. */
  lockDirection?: boolean
}

type Mirroring = VectorVertex['handleMirroring']

/** Dragging the handles of a point of the open path, and turning a point smooth or sharp. */
export function createVectorEditHandleActions(
  editor: Editor,
  getNodeEditState: () => NodeEditState | null
) {
  function setHandles(
    { segments, vertices }: NodeEditState,
    vertexIndex: number,
    handles: readonly HandleInfo[],
    tangentOf: (handle: HandleInfo, index: number) => Vector,
    mirroring: Mirroring
  ) {
    handles.forEach((handle, index) => {
      segments[handle.segmentIndex][handle.tangentField] = tangentOf(handle, index)
    })
    vertices[vertexIndex].handleMirroring = mirroring
    editor.requestRepaint()
  }

  const straighten = (session: NodeEditState, vertexIndex: number, handles: HandleInfo[]) =>
    setHandles(session, vertexIndex, handles, () => ({ x: 0, y: 0 }), 'NONE')

  /** Moves a dragged handle, and with it the one across a point that mirrors its handles. */
  function nodeEditSetHandle(
    segmentIndex: number,
    tangentField: TangentField,
    tangent: Vector,
    { breakMirroring, continuous, lockDirection }: HandleDragOptions = {}
  ) {
    const session = getNodeEditState()
    if (!session) return
    const segment = session.segments[segmentIndex]
    const vertexIndex = tangentField === 'tangentStart' ? segment.start : segment.end
    const vertex = session.vertices[vertexIndex]

    let applied = { x: tangent.x, y: tangent.y }
    if (continuous) {
      const handles = findAllHandles(session, vertexIndex)
      const dragged = handles.find(
        (handle) => handle.segmentIndex === segmentIndex && handle.tangentField === tangentField
      )
      const aligned = dragged && alignedWithOpposite(session, vertex, dragged, handles, tangent)
      if (aligned) {
        applied = aligned
        vertex.handleMirroring = 'ANGLE'
      }
    }
    segment[tangentField] = applied

    const mode = vertex.handleMirroring ?? 'NONE'
    if (breakMirroring && !(lockDirection && mode === 'NONE')) vertex.handleMirroring = 'NONE'
    else if (mode !== 'NONE') {
      const opposite = findOppositeHandle(session, vertexIndex, segmentIndex)
      if (opposite) {
        const across = session.segments[opposite.segmentIndex]
        const { x, y } = across[opposite.tangentField]
        const mirrored = mirrorHandle(
          applied,
          mode,
          mode === 'ANGLE' ? Math.hypot(x, y) : undefined
        )
        if (mirrored) across[opposite.tangentField] = mirrored
      }
    }
    editor.requestRepaint()
  }

  /** Pulls a handle out of a point, and mirrors it on the others unless it is `independent`. */
  function nodeEditBendHandle(
    vertexIndex: number,
    dx: number,
    dy: number,
    independent: boolean,
    segmentIndex: number | null,
    tangentField: TangentField | null
  ) {
    const session = getNodeEditState()
    if (!session) return
    const handles = findAllHandles(session, vertexIndex)
    const isPulled = (handle: HandleInfo) =>
      handle.segmentIndex === segmentIndex && handle.tangentField === tangentField
    if (!handles.some(isPulled)) return
    setHandles(
      session,
      vertexIndex,
      independent ? handles.filter(isPulled) : handles,
      (handle) => (isPulled(handle) ? { x: dx, y: dy } : { x: -dx, y: -dy }),
      independent ? 'NONE' : 'ANGLE_AND_LENGTH'
    )
  }

  function nodeEditZeroVertexHandles(vertexIndex: number) {
    const session = getNodeEditState()
    if (!session) return
    rememberShape(session)
    straighten(session, vertexIndex, findAllHandles(session, vertexIndex))
  }

  /**
   * Double-clicking a point in Figma toggles it: a sharp point grows mirrored handles, a point with
   * handles turns sharp. One undo step, committed to the layer.
   */
  function nodeEditToggleVertexSmooth(vertexIndex: number) {
    const session = getNodeEditState()
    if (!session) return
    const handles = findAllHandles(session, vertexIndex)
    if (handles.length === 0) return
    rememberShape(session)
    const isCurved = handles.some(({ segmentIndex, tangentField }) => {
      const { x, y } = session.segments[segmentIndex][tangentField]
      return x !== 0 || y !== 0
    })
    if (isCurved) {
      straighten(session, vertexIndex, handles)
      return
    }
    const smooth = smoothVertexTangents(session.vertices, vertexIndex, handles)
    setHandles(session, vertexIndex, handles, (_, i) => smooth.tangents[i], smooth.mirroring)
  }

  return {
    nodeEditSetHandle,
    nodeEditBendHandle,
    nodeEditZeroVertexHandles,
    nodeEditToggleVertexSmooth
  }
}

import { xor } from 'es-toolkit/array'

import type { Editor } from '@kalka/core/editor'
import { vectorHandleId } from '@kalka/core/vector'
import type { Vector } from '@kalka/scene-graph/primitives'

import type { DragEditHandle, DragEditNode, DragState } from '#vue/shared/input/types'
import { hitTestEditHandle, hitTestEditVertex, isEndpoint } from '#vue/shared/input/vector/hit-test'
import { applyNodeEditSnap } from '#vue/shared/input/vector/snap'
import {
  getNodeEditState,
  nodeEditMethods,
  type NodeEditState
} from '#vue/shared/input/vector/state'

type Press = Pick<MouseEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>

/** Picks up the Bézier handle under the press; Shift adds it to the selected ones or drops it. */
function pressHandle(
  state: NodeEditState,
  { shiftKey }: Press,
  cx: number,
  cy: number,
  editor: Editor
): DragEditHandle | null {
  const hit = hitTestEditHandle(editor, cx, cy)
  if (!hit) return null
  const id = vectorHandleId(hit.segmentIndex, hit.tangentField)
  if (shiftKey) {
    state.selectedHandles = new Set(xor([...state.selectedHandles], [id]))
  } else {
    state.selectedVertexIndices = new Set()
    state.selectedHandles = new Set([id])
  }
  const { x, y } = state.segments[hit.segmentIndex][hit.tangentField]
  return { type: 'edit-handle', ...hit, startX: cx, startY: cy, initialTangent: { x, y } }
}

/** Picks up the point under the press with the other selected ones; Cmd or Ctrl bends it. */
function pressVertex(
  state: NodeEditState,
  press: Press,
  cx: number,
  cy: number,
  editor: Editor
): DragState | null {
  const vertexIndex = hitTestEditVertex(editor, cx, cy)
  if (vertexIndex === null) return null
  const { nodeEditSelectVertex } = nodeEditMethods(editor)
  if (!press.shiftKey) state.selectedHandles = new Set()

  if (press.metaKey || press.ctrlKey) {
    nodeEditSelectVertex?.(vertexIndex, false)
    const { x, y } = state.vertices[vertexIndex]
    return {
      type: 'bend-handle',
      vertexIndex,
      startX: x,
      startY: y,
      lockedMode: null,
      dragSamples: [],
      target: null
    }
  }

  // Pressing one of several selected points keeps them all, to drag them together.
  if (press.shiftKey || !state.selectedVertexIndices.has(vertexIndex))
    nodeEditSelectVertex?.(vertexIndex, press.shiftKey)
  const origPositions = new Map<number, Vector>()
  for (const index of [...state.selectedVertexIndices, vertexIndex]) {
    const { x, y } = state.vertices[index]
    origPositions.set(index, { x, y })
  }
  return { type: 'edit-node', startX: cx, startY: cy, origPositions }
}

/** A press while a path is edited: on one of its handles or points, or outside, which ends it. */
export function handleNodeEditDown(
  e: Press,
  cx: number,
  cy: number,
  editor: Editor,
  setDrag: (d: DragState) => void
) {
  const state = getNodeEditState(editor)
  if (!state) return
  const drag = pressHandle(state, e, cx, cy, editor) ?? pressVertex(state, e, cx, cy, editor)
  const { exitNodeEditMode, nodeEditPushHistory } = nodeEditMethods(editor)
  if (!drag) {
    exitNodeEditMode?.(true)
    return
  }
  nodeEditPushHistory?.()
  setDrag(drag)
}

/**
 * A press of the Pen tool on the path being edited: it adds a point, continues the path from an
 * end, or with Alt takes a point out.
 */
export function handlePenNodeEditDown(e: Press, cx: number, cy: number, editor: Editor) {
  const state = getNodeEditState(editor)
  if (!state) return
  const methods = nodeEditMethods(editor)
  const vertexIndex = hitTestEditVertex(editor, cx, cy)
  if (vertexIndex === null) {
    methods.nodeEditAddVertex?.(cx, cy)
  } else if (e.altKey) {
    methods.nodeEditRemoveVertex?.(vertexIndex)
  } else if (isEndpoint(vertexIndex, state.segments)) {
    const { nodeId } = state
    methods.exitNodeEditMode?.(true)
    methods.penResumeFromEndpoint?.(nodeId, vertexIndex)
  }
}

/** The part of `tangent` along the way `initial` points, which Shift keeps a handle on. */
function alongTangent(tangent: Vector, initial: Vector): Vector {
  const length = Math.hypot(initial.x, initial.y)
  if (length <= 1e-6) return tangent
  const way = { x: initial.x / length, y: initial.y / length }
  const reach = Math.max(0, tangent.x * way.x + tangent.y * way.y)
  return { x: way.x * reach, y: way.y * reach }
}

function moveVertices(
  d: DragEditNode,
  cx: number,
  cy: number,
  state: NodeEditState,
  editor: Editor,
  snapping: boolean
) {
  let delta = { x: cx - d.startX, y: cy - d.startY }
  if (snapping) delta = applyNodeEditSnap(d, delta.x, delta.y, editor, state)
  else editor.setSnapGuides([])
  for (const [index, { x, y }] of d.origPositions) {
    state.vertices[index] = { ...state.vertices[index], x: x + delta.x, y: y + delta.y }
  }
  editor.requestRepaint()
}

/** Keys held while a point or a handle moves, as Figma reads them. */
export function handleNodeEditMove(
  d: DragEditNode | DragEditHandle,
  cx: number,
  cy: number,
  editor: Editor,
  { altKey, ctrlKey, metaKey, shiftKey }: Press
) {
  const state = getNodeEditState(editor)
  if (!state) return
  if (d.type === 'edit-node') {
    moveVertices(d, cx, cy, state, editor, !ctrlKey)
    return
  }
  const { x, y, handleMirroring } = state.vertices[d.vertexIndex]
  const pulled = { x: cx - x, y: cy - y }
  const mirrored = handleMirroring === 'ANGLE' || handleMirroring === 'ANGLE_AND_LENGTH'
  const tangent =
    shiftKey && mirrored && d.initialTangent ? alongTangent(pulled, d.initialTangent) : pulled
  nodeEditMethods(editor).nodeEditSetHandle?.(d.segmentIndex, d.tangentField, tangent, {
    breakMirroring: altKey,
    continuous: metaKey || ctrlKey,
    lockDirection: shiftKey
  })
}

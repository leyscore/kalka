import { ROTATION_SNAP_DEGREES } from '@kalka/core/constants'
import type { Editor } from '@kalka/core/editor'
import type { Vector } from '@kalka/scene-graph/primitives'

import {
  hitTestCornerRotationByMatrix,
  hitTestTopRotationHandleByMatrix,
  liveGeometry
} from '#vue/shared/input/geometry'
import type { DragRotate } from '#vue/shared/input/types'

function angleFrom(center: Vector, cx: number, cy: number): number {
  return (Math.atan2(cy - center.y, cx - center.x) * 180) / Math.PI
}

/** The same angle within half a turn either way. */
function shortestTurn(degrees: number): number {
  return ((((degrees + 180) % 360) + 360) % 360) - 180
}

/** Picks up the one selected layer by its rotation handle, or from just outside a corner. */
export function tryStartRotation(editor: Editor, cx: number, cy: number): DragRotate | null {
  const { selectedIds, zoom, rotationPreview } = editor.state
  const [nodeId, other] = selectedIds
  const node = nodeId && !other ? editor.graph.getNode(nodeId) : undefined
  if (!node || node.locked) return null
  const pressed =
    hitTestTopRotationHandleByMatrix(cx, cy, node, editor.graph, zoom, rotationPreview) ||
    hitTestCornerRotationByMatrix(cx, cy, node, editor.graph, zoom, rotationPreview) !== null
  if (!pressed) return null

  const geometry = liveGeometry(editor)
  const center = geometry.rotationOrigin(node)
  const { rotation } = geometry.node(node)
  editor.setRotationPreview({ nodeId, angle: rotation })
  return {
    type: 'rotate',
    nodeId,
    center,
    pointerAngle: angleFrom(center, cx, cy),
    rotation,
    direction: geometry.rotationDirection(node)
  }
}

/** Turns the layer with the pointer about its middle; Shift stops at whole steps. */
export function handleRotateMove(
  d: DragRotate,
  cx: number,
  cy: number,
  editor: Editor,
  shiftKey: boolean
) {
  const turned = shortestTurn(angleFrom(d.center, cx, cy) - d.pointerAngle)
  const angle = d.rotation + turned * d.direction
  const step = ROTATION_SNAP_DEGREES
  const landed = shiftKey ? Math.round(angle / step) * step : angle
  editor.setRotationPreview({ nodeId: d.nodeId, angle: shortestTurn(landed) })
}

/** Records the turn as one undo step, unless the layer is back where it was. */
export function commitRotation(d: DragRotate, editor: Editor) {
  const preview = editor.state.rotationPreview
  if (preview?.nodeId === d.nodeId && preview.angle !== d.rotation) {
    editor.updateNode(d.nodeId, { rotation: preview.angle })
    editor.commitRotation(d.nodeId, d.rotation)
  }
  if (editor.state.rotationPreview === preview) editor.setRotationPreview(null)
}

export function cancelRotation(d: DragRotate, editor: Editor) {
  if (editor.state.rotationPreview?.nodeId === d.nodeId) editor.setRotationPreview(null)
}

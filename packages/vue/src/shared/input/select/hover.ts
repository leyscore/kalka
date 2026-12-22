import type { Editor } from '@kalka/core/editor'

import { hoverBlurHandle } from '#vue/shared/input/blur'
import { hoverCornerRadiusHandle } from '#vue/shared/input/corner-radius'
import { resizeCursor } from '#vue/shared/input/cursors'
import {
  cornerRotationCursor,
  hitTestCornerRotationByMatrix,
  liveGeometry,
  resizeHandleAt
} from '#vue/shared/input/geometry'
import { hoverGradientHandle } from '#vue/shared/input/gradient'
import { layerByName, type HitTestFns } from '#vue/shared/input/select/hit'
import { hoverSmartSelection } from '#vue/shared/input/smart-selection'
import { getNodeEditState } from '#vue/shared/input/vector/state'

type HoverTests = Omit<HitTestFns, 'isInsideContainerBounds'>

/** The cursor over a resize handle of any selected layer. */
function resizingCursor(cx: number, cy: number, editor: Editor): string | null {
  const geometry = liveGeometry(editor)
  for (const id of editor.state.selectedIds) {
    const node = editor.graph.getNode(id)
    const hit = node && resizeHandleAt(cx, cy, node, geometry, editor.state.zoom)
    if (hit) return resizeCursor(hit.rotation)
  }
  return null
}

/** The cursor just outside a corner of the one selected layer. */
function rotatingCursor(cx: number, cy: number, editor: Editor): string | null {
  const { selectedIds, zoom, rotationPreview } = editor.state
  const [id, other] = selectedIds
  const node = id && !other ? editor.graph.getNode(id) : undefined
  if (!node) return null
  const corner = hitTestCornerRotationByMatrix(cx, cy, node, editor.graph, zoom, rotationPreview)
  return corner && cornerRotationCursor(corner, node, liveGeometry(editor))
}

/**
 * What a pointer move over the canvas shows: it highlights the layer a click would select, and
 * returns the cursor of the handle under the pointer, if there is one.
 */
export function updateHoverCursor(
  cx: number,
  cy: number,
  editor: Editor,
  fns: HoverTests,
  deep = false
): string | null {
  if (getNodeEditState(editor)) {
    editor.setHoveredNode(null)
    editor.setCornerRadiusHandle(null)
    return null
  }
  const cursor =
    hoverGradientHandle(editor, cx, cy) ??
    hoverBlurHandle(editor, cx, cy) ??
    hoverCornerRadiusHandle(editor, cx, cy) ??
    resizingCursor(cx, cy, editor) ??
    hoverSmartSelection(editor, cx, cy) ??
    rotatingCursor(cx, cy, editor)
  const named = deep ? null : layerByName(cx, cy, fns)
  const hit = named ?? fns.hitTestInScope(cx, cy, deep)
  editor.setHoveredNode(hit && !editor.state.selectedIds.has(hit.id) ? hit.id : null)
  return cursor
}

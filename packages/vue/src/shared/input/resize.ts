import { toRaw } from 'vue'

import type { Editor } from '@kalka/core/editor'
import { computeAllLayouts } from '@kalka/core/layout'
import { calibratePathTextLayout, reflowPathTextGlyphs } from '@kalka/core/text'
import type { SceneNode } from '@kalka/scene-graph'
import { copyStrokes } from '@kalka/scene-graph/copy'
import type { Rect } from '@kalka/scene-graph/primitives'
import {
  computeConstrainedResizeChanges,
  scaledGeometryChanges,
  type ResizeSnapshot
} from '@kalka/scene-graph/resize'

import { calculateResizeRect } from '#vue/shared/input/resize/rect'
import { snapMovingEdges } from '#vue/shared/input/resize/snap'
import type { DragResize } from '#vue/shared/input/types'

export { commitResizePreview } from '#vue/shared/input/resize/commit'
export { constrainToAspectRatio } from '#vue/shared/input/resize/rect'
export { tryStartResize } from '#vue/shared/input/resize/start'

type Size = Pick<Rect, 'width' | 'height'>

/**
 * Text on a path resized as Figma does it: the letters keep their size and take new places along
 * the stretched path. The outlines baked for the old places cannot follow, so they are emptied for
 * the renderer to draw again from the letters. Null for a layer that has no path to lay text on.
 */
function pathTextChanges(
  before: Pick<ResizeSnapshot, 'textPathData' | 'textPathBox' | 'derivedTextGlyphs' | 'strokes'>,
  from: Size,
  to: Size
): Partial<SceneNode> | null {
  const { textPathData, textPathBox, derivedTextGlyphs } = before
  if (!textPathData || !textPathBox || !derivedTextGlyphs?.length) return null
  if (from.width <= 0 || from.height <= 0) return null
  const layout = calibratePathTextLayout(derivedTextGlyphs, textPathData, textPathBox)
  if (!layout) return null
  const [scaleX, scaleY] = [to.width / from.width, to.height / from.height]
  const stretched = {
    x: textPathBox.x * scaleX,
    y: textPathBox.y * scaleY,
    width: textPathBox.width * scaleX,
    height: textPathBox.height * scaleY
  }
  const placed = reflowPathTextGlyphs(derivedTextGlyphs, textPathData, layout, stretched)
  return (
    placed && {
      derivedTextGlyphs: placed,
      textPathBox: stretched,
      strokeGeometry: [],
      strokes: copyStrokes(before.strokes)
    }
  )
}

/** The resized layer's own changes: its box, and what is drawn inside it stretched to fit. */
function layerChanges(d: DragResize, rect: Rect): Partial<SceneNode> {
  const before = {
    vectorNetwork: d.origVectorNetwork,
    fillGeometry: d.origFillGeometry,
    strokeGeometry: d.origStrokeGeometry,
    derivedTextGlyphs: d.origDerivedTextGlyphs,
    strokes: d.origStrokes,
    textPathData: d.origTextPathData,
    textPathBox: d.origTextPathBox
  }
  const { width, height } = d.origRect
  return {
    ...rect,
    ...scaledGeometryChanges(before, width, height, rect.width, rect.height),
    ...pathTextChanges(before, d.origRect, rect)
  }
}

/** Places the layers inside by their constraints, from where they were at the press. */
function placeDescendants(d: DragResize, rect: Rect, editor: Editor) {
  const { origChildren, origRect, nodeId } = d
  if (!origChildren || origRect.width <= 0 || origRect.height <= 0) return
  const placed = computeConstrainedResizeChanges(editor.graph, nodeId, origRect, rect, origChildren)
  for (const [id, changes] of placed) {
    const before = origChildren.get(id)
    const { width = before?.width ?? 0, height = before?.height ?? 0 } = changes
    const reflowed = before && pathTextChanges(before, before, { width, height })
    editor.graph.updateNodePreview(id, { ...changes, ...reflowed })
    editor.renderer?.invalidateVectorPath(id)
  }
}

/** Shows the layer resized to a pointer position; nothing is recorded until the release. */
export function applyResize(
  drag: DragResize,
  cx: number,
  cy: number,
  constrain: boolean,
  editor: Editor,
  disableSnapping = false
) {
  // A drag kept in a Vue ref would put its proxies in the document, which cannot be copied.
  const d = toRaw(drag)
  const { nodeId, handle } = d
  const dragged = calculateResizeRect(handle, d.origRect, cx - d.startX, cy - d.startY, constrain)
  const rect = constrain
    ? dragged
    : snapMovingEdges(d, nodeId, handle, dragged, editor, disableSnapping)
  d.appliedRect = { ...rect }

  const changes = layerChanges(d, rect)
  editor.graph.updateNodePreview(nodeId, changes)
  if (changes.fillGeometry || changes.strokeGeometry || changes.vectorNetwork)
    editor.renderer?.invalidateVectorPath(nodeId)

  // The first pass sizes the layers inside, so that the browser can lay out the ones that hug or
  // fill; the second places the others in the boxes that gives.
  for (let pass = 0; pass < 2; pass++) {
    placeDescendants(d, rect, editor)
    editor.graph.runPreviewUpdates(() => computeAllLayouts(editor.graph, nodeId))
  }
  editor.requestRepaint()
}

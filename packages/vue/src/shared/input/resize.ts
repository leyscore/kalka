import { omit } from 'es-toolkit'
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

import { previewCellResize } from '#vue/shared/input/resize/cell'
import { calculateResizeRect, resizeAroundCenter } from '#vue/shared/input/resize/rect'
import { dragOwnEdges, snapMovingEdges } from '#vue/shared/input/resize/snap'
import type { DragResize } from '#vue/shared/input/types'

export { commitResizePreview } from '#vue/shared/input/resize/commit'
export { constrainToAspectRatio } from '#vue/shared/input/resize/rect'
export { tryStartResize } from '#vue/shared/input/resize/start'

/**
 * Text on a path resized as Figma does it: the letters keep their size and take new places along
 * the stretched path. The outlines baked for the old places cannot follow, so they are emptied for
 * the renderer to draw again from the letters. Null for a layer that has no path to lay text on.
 */
function pathTextChanges(
  before: ResizeSnapshot,
  to: Pick<Rect, 'width' | 'height'>
): Partial<SceneNode> | null {
  const { textPathData, textPathBox, derivedTextGlyphs } = before
  if (!textPathData || !textPathBox || !derivedTextGlyphs?.length) return null
  if (before.width <= 0 || before.height <= 0) return null
  const layout = calibratePathTextLayout(derivedTextGlyphs, textPathData, textPathBox)
  if (!layout) return null
  const [scaleX, scaleY] = [to.width / before.width, to.height / before.height]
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

/**
 * The changes of a resized layer without those to its borders, when it is an element of a page
 * kept as it was written: a border has the width its code gives it, whatever the size of the box.
 */
function keepingWrittenBorders(
  { graph }: Editor,
  id: string,
  changes: Partial<SceneNode>
): Partial<SceneNode> {
  return graph.getNode(id)?.writtenElement == null ? changes : omit(changes, ['strokes'])
}

/** The resized layer's own changes: its box, and what is drawn inside it stretched to fit. */
function layerChanges(
  { before, nodeId }: DragResize,
  rect: Rect,
  editor: Editor
): Partial<SceneNode> {
  return {
    ...rect,
    ...keepingWrittenBorders(editor, nodeId, scaledGeometryChanges(before, before, rect)),
    ...pathTextChanges(before, rect)
  }
}

/** Places the layers inside by their constraints, from where they were at the press. */
function placeDescendants(d: DragResize, rect: Rect, editor: Editor) {
  const { inside, before, nodeId } = d
  if (!inside || before.width <= 0 || before.height <= 0) return
  const placed = computeConstrainedResizeChanges(editor.graph, nodeId, before, rect, inside)
  d.placed ??= new Set()
  for (const [id, changes] of placed) {
    d.placed.add(id)
    const layer = inside.get(id)
    const reflowed =
      layer &&
      pathTextChanges(layer, {
        width: changes.width ?? layer.width,
        height: changes.height ?? layer.height
      })
    editor.graph.updateNodePreview(id, {
      ...keepingWrittenBorders(editor, id, changes),
      ...reflowed
    })
    editor.renderer?.invalidateVectorPath(id)
  }
}

/**
 * Shows the layer resized to a pointer position; nothing is recorded until the release.
 * `fromCenter` (Option) moves the opposite edges as far the other way, in the layer's own axes.
 */
export function applyResize(
  drag: DragResize,
  cx: number,
  cy: number,
  constrain: boolean,
  editor: Editor,
  disableSnapping = false,
  fromCenter = false
) {
  // A drag kept in a Vue ref would put its proxies in the document, which cannot be copied.
  const d = toRaw(drag)
  const { nodeId, handle, start, before } = d
  const moved = { x: cx - start.x, y: cy - start.y }
  const dragged = calculateResizeRect(handle, before, moved, constrain)
  const held = constrain
    ? dragged
    : snapMovingEdges(d, nodeId, handle, dragged, editor, disableSnapping)

  // A cell of a table is placed by its row and column, so it has no center to hold.
  if (previewCellResize(d, held, editor)) return
  const node = fromCenter ? editor.graph.getNode(nodeId) : undefined
  let rect = held
  if (node) {
    // As without Option, a box kept in proportion lands on nothing.
    const pulled = dragOwnEdges(d, node, moved, editor, disableSnapping || constrain)
    rect = resizeAroundCenter(node, handle, before, pulled, constrain)
  }
  const changes = layerChanges(d, rect, editor)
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

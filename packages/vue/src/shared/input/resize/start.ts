import type { Editor } from '@kalka/core/editor'
import { collectResizeDescendants, createResizeSnapshot } from '@kalka/scene-graph/resize'

import { liveGeometry, resizeHandleAt } from '#vue/shared/input/geometry'
import type { DragResize } from '#vue/shared/input/types'

/** Picks up the resize handle of a selected layer at a point, with the layer as it is now. */
export function tryStartResize(cx: number, cy: number, editor: Editor): DragResize | null {
  const geometry = liveGeometry(editor)
  for (const nodeId of editor.state.selectedIds) {
    const node = editor.graph.getNode(nodeId)
    const hit =
      node && !node.locked ? resizeHandleAt(cx, cy, node, geometry, editor.state.zoom) : null
    if (!node || !hit) continue
    const { x, y, width, height, style, ...geometryNow } = createResizeSnapshot(node)
    const origRect = { x, y, width, height }
    return {
      type: 'resize',
      handle: hit.handle,
      startX: cx,
      startY: cy,
      nodeId,
      origRect,
      origStyle: style,
      origVectorNetwork: geometryNow.vectorNetwork,
      origFillGeometry: geometryNow.fillGeometry,
      origStrokeGeometry: geometryNow.strokeGeometry,
      origDerivedTextGlyphs: geometryNow.derivedTextGlyphs,
      origStrokes: geometryNow.strokes,
      origTextPathData: geometryNow.textPathData,
      origTextPathBox: geometryNow.textPathBox,
      origChildren: collectResizeDescendants(editor.graph, nodeId),
      appliedRect: { ...origRect }
    }
  }
  return null
}

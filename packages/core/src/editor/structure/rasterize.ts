import type { Fill } from '@kalka/scene-graph'
import { getWorldMatrix } from '@kalka/scene-graph/coordinate'
import type { VisualBounds } from '@kalka/scene-graph/geometry'
import Matrix from '@kalka/scene-graph/matrix'

import { TRANSPARENT } from '#core/constants'
import { getNodeEditCapability } from '#core/editor/capabilities'
import { prepareSlotEdits } from '#core/editor/components/slots'
import { captureDocumentChange, pushDocumentChange } from '#core/editor/history/document-change'
import type { EditorContext } from '#core/editor/types'
import { computeImageHash } from '#core/figma-api'

import { replaceableSiblings, selectedLayers } from './selection'

/**
 * Figma's Rasterize selection, once the selection has been drawn: the selected layers give way
 * to one image of them, "Image", where the lowest of them was, filling the region the drawing
 * covers. One undo step; null when the selection cannot be replaced, such as layers of different
 * parents, a locked layer or the fixed part of an instance.
 */
export function replaceSelectionWithImage(
  ctx: EditorContext,
  bytes: Uint8Array,
  bounds: VisualBounds
): string | null {
  const nodes = selectedLayers(ctx)
  if (nodes.some((node) => !getNodeEditCapability(ctx.graph, node.id).editable)) return null
  const shared = replaceableSiblings(ctx, nodes)
  const width = bounds.maxX - bounds.minX
  const height = bounds.maxY - bounds.minY
  if (!shared || width <= 0 || height <= 0) return null
  const { siblings, parent } = shared
  const parentId = parent.id
  return ctx.undo.runBatch('Rasterize selection', () => {
    prepareSlotEdits(ctx, [parentId])

    const pageId = ctx.state.currentPageId
    const before = new Set(ctx.state.selectedIds)
    const finish = captureDocumentChange(ctx.graph, pageId)
    const index = Math.min(...siblings.map((node) => parent.childIds.indexOf(node.id)))
    const inverse =
      parent.type === 'CANVAS' ? null : Matrix.invert(getWorldMatrix(parent, ctx.graph))
    const origin = inverse
      ? Matrix.mapPoint(inverse, { x: bounds.minX, y: bounds.minY })
      : { x: bounds.minX, y: bounds.minY }
    const hash = computeImageHash(bytes)
    ctx.graph.images.set(hash, bytes)
    const fill: Fill = {
      type: 'IMAGE',
      imageHash: hash,
      imageScaleMode: 'FILL',
      color: TRANSPARENT,
      opacity: 1,
      visible: true
    }
    const image = ctx.graph.createNode('RECTANGLE', parentId, {
      name: 'Image',
      x: origin.x,
      y: origin.y,
      width,
      height,
      fills: [fill]
    })
    ctx.graph.insertChildAt(image.id, parentId, Math.max(0, index))
    for (const node of siblings) ctx.graph.deleteNode(node.id)
    const change = finish()
    const after = new Set([image.id])
    ctx.setSelectedIds(new Set(after))
    pushDocumentChange(ctx, 'Rasterize selection', change, before, after)
    ctx.requestRender()
    return image.id
  })
}

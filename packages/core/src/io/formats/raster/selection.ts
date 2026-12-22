import { getWorldMatrix, type Mat3, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

import type { PageRef } from '#core/document-refs'

const DEGREES = 180 / Math.PI

/** The fields that place a layer where `matrix` puts it when nothing encloses it. */
function placedBy(matrix: Mat3, { width, height }: Readonly<SceneNode>): Partial<SceneNode> {
  const [a, b, tx, c, d, ty] = matrix
  // A layer mirrored both ways is one turned half round, so mirroring is only ever horizontal.
  const flipX = a * d - b * c < 0
  const angle = Math.atan2(c, flipX ? d : a)
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const mirror = flipX ? -1 : 1
  // A layer turns about its centre, so its position is what is left once the centre is placed.
  const halfWidth = width / 2
  const halfHeight = height / 2
  return {
    x: tx - halfWidth + mirror * cos * halfWidth + mirror * -sin * halfHeight,
    y: ty - halfHeight + sin * halfWidth + cos * halfHeight,
    rotation: angle * DEGREES,
    flipX,
    flipY: false
  }
}

/**
 * Leaves only the selected layers on the page of a copy: each
 * directly on the page, where it stands in the document, without the layers around it.
 */
export function prepareSelectionRenderGraph(
  source: SceneGraph,
  { graph: renderGraph, pageId }: PageRef,
  nodeIds: string[]
): void {
  if (!renderGraph.getNode(pageId)) return
  const childIds = nodeIds.filter((id) => renderGraph.hasNode(id))
  renderGraph.setNodeFieldsRaw(pageId, { childIds })
  for (const id of childIds) {
    const copy = renderGraph.getNode(id)
    const original = source.getNode(id)
    if (!copy || !original || original.parentId === pageId) continue
    const place = placedBy(getWorldMatrix(original, source), copy)
    renderGraph.setNodeFieldsRaw(id, { parentId: pageId, ...place })
  }
  renderGraph.clearAbsPosCache()
}

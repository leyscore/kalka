import type { SceneGraph } from '@kalka/scene-graph'

interface EditListener {
  /** A layer was made, changed, moved or deleted; `formerParentId` is where it no longer is. */
  layer: (layerId: string, formerParentId?: string | null) => void
  /** Something changed on the page of this layer. */
  pageOf: (layerId: string | null | undefined) => void
}

/** Tells of every edit to a document, as the layers and the pages it concerns. */
export function followEdits(graph: SceneGraph, { layer, pageOf }: EditListener): () => void {
  function moved(layerId: string, from: string | null | undefined, to: string | null) {
    layer(layerId, from)
    pageOf(from)
    pageOf(to)
  }
  function changed(layerId: string) {
    layer(layerId)
    pageOf(layerId)
  }
  return graph.onNodeEvents({
    created: ({ id }) => changed(id),
    updated: (id) => changed(id),
    loaded(layerIds, parentIds) {
      for (const id of layerIds) layer(id)
      parentIds.forEach(pageOf)
    },
    deleted: (id, parentId) => moved(id, parentId, null),
    reparented: moved,
    reordered: (id, parentId, _index, formerParentId) => moved(id, formerParentId, parentId)
  })
}

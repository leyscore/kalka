import { cloneNodeProps } from '../copy'
import type { SceneGraph } from '../index'
import type { GraphTransferPlan } from './plan'

/** What a document has by an id, which it must still have. */
function current<T>(items: ReadonlyMap<string, T>, id: string, kind: string): T {
  const item = items.get(id)
  if (item === undefined) throw new Error(`Missing transferred ${kind} ${id}`)
  return item
}

/**
 * The plan that would bring what a transfer brought as it is now, for a redo to bring back: once
 * in the document, pasted layers are moved to their place.
 */
export function captureTransferredState(
  graph: SceneGraph,
  original: GraphTransferPlan
): GraphTransferPlan {
  const images: GraphTransferPlan['images'] = new Map()
  for (const hash of original.images.keys())
    images.set(hash, current(graph.images, hash, 'image').slice())
  const activeModes: GraphTransferPlan['activeModes'] = new Map()
  for (const { id } of original.collections)
    activeModes.set(id, current(graph.activeMode, id, 'active mode'))

  return {
    ...structuredClone({
      nodeIds: original.nodeIds,
      rootIds: original.rootIds,
      dependencyPageIds: original.dependencyPageIds,
      variables: original.variables.map(({ id }) => current(graph.variables, id, 'variable')),
      collections: original.collections.map(({ id }) =>
        current(graph.variableCollections, id, 'collection')
      )
    }),
    nodes: original.nodes.map(({ id }) => {
      const layer = graph.getNode(id)
      if (!layer) throw new Error(`Missing transferred node ${id}`)
      if (!layer.parentId) throw new Error(`Missing transferred parent ${id}`)
      const props = cloneNodeProps(layer, null)
      return { id, type: layer.type, parentId: layer.parentId, props }
    }),
    activeModes,
    images
  }
}

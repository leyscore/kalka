import { omit } from 'es-toolkit'

import { isFigPagePending } from '@kalka/core/io/formats/fig'
import type { SceneGraph } from '@kalka/scene-graph'

/**
 * Makes `graph` hold what `incoming` holds, as one edit of the live document: every page under
 * the root is replaced by the incoming ones, keeping the layers' IDs, and the images and
 * variables are the incoming ones. The root stays, with its comments and reviews, so the room
 * keeps its document and everyone in it receives the change like any other edit.
 *
 * A page still in the `.fig` the document was opened from stays as it is: nobody has changed what
 * it holds, which loads when it is shown. Replaced, it would load a second time over its copy.
 */
export function replaceDocumentContent(graph: SceneGraph, incoming: SceneGraph): void {
  for (const [hash, data] of incoming.images) graph.images.set(hash, data)
  graph.withBufferedEvents(() => {
    const unread = new Set(
      incoming
        .getChildren(incoming.rootId)
        .flatMap(({ id }) => (graph.getNode(id) && isFigPagePending(graph, id) ? [id] : []))
    )
    for (const child of graph.getChildren(graph.rootId))
      if (!unread.has(child.id)) graph.deleteNode(child.id)
    const copy = (id: string, parentId: string) => {
      const node = incoming.getNode(id)
      if (!node) return
      const props = omit(structuredClone(node), ['id', 'parentId', 'childIds'])
      graph.createNodeWithId(id, node.type, parentId, { ...props, childIds: [] })
      for (const childId of node.childIds) copy(childId, id)
    }
    for (const [index, page] of incoming.getChildren(incoming.rootId).entries()) {
      if (unread.has(page.id)) graph.updateNode(page.id, { name: page.name })
      else copy(page.id, graph.rootId)
      graph.reorderChild(page.id, graph.rootId, index)
    }
  })
  graph.variables.clear()
  for (const [id, variable] of incoming.variables)
    graph.variables.set(id, structuredClone(variable))
  graph.variableCollections.clear()
  for (const [id, collection] of incoming.variableCollections) {
    graph.variableCollections.set(id, structuredClone(collection))
  }
}

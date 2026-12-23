import { omit } from 'es-toolkit'

import { isFigPagePending, populateFigPage } from '@kalka/core/io/formats/fig'
import type { SceneGraph } from '@kalka/scene-graph'

/**
 * Makes `graph` hold what `incoming` holds, as one edit of the live document: every page under
 * the root is replaced by the incoming ones, keeping the layers' IDs, and the images and
 * variables are the incoming ones. The root stays, with its comments and reviews, so the room
 * keeps its document and everyone in it receives the change like any other edit.
 *
 * A page still in the `.fig` the document was opened from is loaded first: replaced before, it
 * would load a second time over its copy. It stays in the file when it is one of `unchanged`,
 * the pages nobody opened since `incoming` was kept, or when `incoming` holds nothing of it:
 * versions once left out the pages that were not opened. Pages still in the file of `incoming`
 * are loaded from it.
 */
export function replaceDocumentContent(
  graph: SceneGraph,
  incoming: SceneGraph,
  unchanged: ReadonlySet<string> = new Set()
): void {
  for (const [hash, data] of incoming.images) graph.images.set(hash, data)
  const unread = new Set<string>()
  for (const { id } of incoming.getChildren(incoming.rootId)) {
    const inFile = isFigPagePending(graph, id)
    if (!inFile || !unchanged.has(id)) populateFigPage(incoming, id)
    if (!inFile) continue
    if (unchanged.has(id) || incoming.getChildren(id).length === 0) unread.add(id)
    else populateFigPage(graph, id)
  }
  graph.withBufferedEvents(() => {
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

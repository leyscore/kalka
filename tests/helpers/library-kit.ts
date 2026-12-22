import type { LibraryCatalog, PublishLibraryInput } from '@kalka/core/library'
import { SceneGraph } from '@kalka/scene-graph'

/** A document with a component for each width given, whose keys are the names in lower case. */
export function componentsOf(widths: Record<string, number>): SceneGraph {
  const graph = new SceneGraph()
  const [page] = graph.getPages()
  for (const [name, width] of Object.entries(widths))
    graph.createNode('COMPONENT', page.id, { name, componentKey: name.toLowerCase(), width })
  return graph
}

/** Publishes a document as the library `kit`, after `previousRevisionId` when it is given. */
export function publishKit(
  catalog: LibraryCatalog,
  graph: SceneGraph,
  previousRevisionId?: string,
  details: Partial<PublishLibraryInput> = {}
) {
  return catalog.publishRevision({
    libraryId: 'kit',
    name: 'Kit',
    graph,
    previousRevisionId,
    ...details
  })
}

import { uniq } from 'es-toolkit/array'

import type { SceneGraph } from '@kalka/scene-graph'

import { extractPageContext } from '#core/io/subgraph'

import type { Side } from './diff'
import { applyDocumentChange, type DocumentChange } from './document-change'
import { pageOfSnapshot, type PageSnapshot } from './snapshot'

/** A graph of its own with one page and `layerIds`, and the document's pictures and variables. */
function standalone(source: SceneGraph, pageId: string, nodeIds: string[] = []): SceneGraph {
  const { images, variables, variableCollections } = source
  return Object.assign(extractPageContext({ graph: source, pageId, nodeIds }), {
    images: new Map(images),
    ...structuredClone({ variables, variableCollections })
  })
}

/**
 * The document apart from the live one, with the page of a snapshot as it was then, so a past
 * state can be drawn or compared with the present one. Other pages are left empty.
 */
export function graphFromPageSnapshot(source: SceneGraph, snapshot: PageSnapshot) {
  const page = pageOfSnapshot(snapshot)
  if (!page || !source.hasNode(page.id)) return null
  const graph = standalone(source, page.id)
  for (const layer of snapshot.values()) graph.setNodeRaw(structuredClone(layer))
  graph.clearAbsPosCache()
  return graph
}

/**
 * A standalone copy of the document with the pages a change touched, and the page it ran on, on
 * one side of the change. The source must be as the change left it, as it is right after the
 * edit. Other pages are left empty.
 */
export function graphFromDocumentChange(
  source: SceneGraph,
  change: DocumentChange,
  side: Side
): SceneGraph | null {
  // A page's own id brings its whole subtree; a layer moved between pages can then move back.
  const pageIds = uniq([change.pageId, ...change.pageIds]).filter((id) => source.hasNode(id))
  // A change that removed every page it touched still needs one to build on; the past side
  // brings the removed ones back.
  const host = pageIds[0] ?? source.getPages()[0]?.id
  if (!host) return null
  const graph = standalone(source, host, pageIds)
  if (side === 'before') applyDocumentChange(graph, change, 'before')
  graph.clearAbsPosCache()
  return graph
}

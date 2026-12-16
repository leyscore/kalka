import { toRaw } from 'vue'

import { addProjectReference } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'

import { mirrorProjectMemory } from './folder'

/**
 * A site opened by its link becomes one of the document's references, pointing at the artboard
 * it was imported into, so agents and people see what the design started from.
 */
export function rememberImportedSite(store: EditorStore, url: URL): void {
  const graph = toRaw(store.graph)
  const artboard = graph.getChildren(store.state.currentPageId).at(0)
  addProjectReference(graph, {
    kind: 'site',
    title: url.hostname.replace(/^www\./, ''),
    url: url.href,
    ...(artboard ? { nodeId: artboard.id } : {})
  })
  mirrorProjectMemory(store)
}

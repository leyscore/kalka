import type { SceneGraph } from '@kalka/scene-graph'

import { archiveChanges, trackArchiveChanges } from '#core/kiwi/fig/session/archive-changes'
import { onLayerChange } from '#core/kiwi/fig/session/layer-events'

/** The file of a document that is still as it was opened, which saving it can give back. */
interface OriginalArchive {
  read(): Promise<Uint8Array>
  forget(): void
}

const originals = new WeakMap<SceneGraph, OriginalArchive>()

/** Keeps a document's file for `originalFigArchive`, until a person changes the document. */
export function keepOriginalFigArchive(graph: SceneGraph, read: () => Promise<Uint8Array>): void {
  forgetOriginalFigArchive(graph)
  const unwatch = onLayerChange(graph, () => {
    // Layers that a page loads from the file, and where layout puts them, are the file's own.
    if (!graph.isApplyingLayout && !graph.isApplyingImportedState) forgetOriginalFigArchive(graph)
  })
  originals.set(graph, { read, forget: unwatch })
  trackArchiveChanges(graph)
}

export function forgetOriginalFigArchive(graph: SceneGraph): void {
  originals.get(graph)?.forget()
  originals.delete(graph)
}

/** Whether variables or settings changed, which no layer tells of. */
function changedBesideLayers(graph: SceneGraph): boolean {
  const changes = archiveChanges(graph)
  if (!changes) return false
  return changes.changedVariables.size > 0 || changes.collectionsChanged || changes.documentChanged
}

/** The file a document was opened from, or null if it no longer says what the document does. */
export async function originalFigArchive(graph: SceneGraph): Promise<Uint8Array | null> {
  const original = originals.get(graph)
  if (!original || changedBesideLayers(graph)) return null
  const bytes = await original.read()
  // The document may have changed while the file was on its way.
  return originals.get(graph) === original ? bytes : null
}

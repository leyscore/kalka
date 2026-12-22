import { findFigThumbnailPageId, populateFigPage } from '@kalka/core/io/formats/fig'
import { computeAllLayouts } from '@kalka/core/layout'
import type { SceneGraph } from '@kalka/scene-graph'

import { readFigDocument } from '@/app/document/io/fig'
import {
  applyImportedDocument,
  type ApplyImportedDocumentOptions
} from '@/app/document/io/imported-document'
import type { EditorPreparationHandle } from '@/app/editor/preparation/types'
import type { EditorStore } from '@/app/editor/session'
import { packLoadedNodes } from '@/app/editor/session/idle-nodes'
import { errorFacts } from '@/app/runtime/error'

import { closeTab } from '../close'
import type { OpeningSession } from '../start'
import { getTabForStore } from '../strip'

/** A `.fig` file holds its layers' geometry, so its first page is laid out as the canvas shows it. */
export const FIG_ON_CANVAS: ApplyImportedDocumentOptions = { laidOutOnCanvas: true, partial: true }

/** The bytes a store or a snapshot kept of a document, as the `.fig` file they came from. */
export function figFile(name: string, bytes: Uint8Array): File {
  return new File([Uint8Array.from(bytes)], `${name}.fig`, { type: 'application/octet-stream' })
}

/**
 * Reads a `.fig` file for the canvas. Its first page is laid out as it is shown, once its fonts
 * are resolved: by the canvas that draws it, or before the switch to it. Only the cover, drawn
 * off screen, is laid out here.
 */
export async function readFig(file: File, signal: AbortSignal): Promise<SceneGraph> {
  const graph = await readFigDocument(file, signal)
  const pages = graph.getPages()
  const coverId = findFigThumbnailPageId(pages)
  if (coverId && coverId !== pages[0]?.id) {
    populateFigPage(graph, coverId)
    graph.applyDerivedLayoutDuring(() => computeAllLayouts(graph, coverId))
  }
  return graph
}

interface ShowDocument extends ApplyImportedDocumentOptions {
  load: EditorPreparationHandle
  /** Ties the document to where it came from, once it is in the session and before it shows. */
  bindSource: () => void | Promise<void>
}

/** Puts a document that was read into the session and shows its first page, fitted in view. */
export async function showDocument(
  store: EditorStore,
  graph: SceneGraph,
  { load, bindSource, ...options }: ShowDocument
): Promise<void> {
  load.update({ phase: 'materializing', detail: store.state.documentName })
  await applyImportedDocument(store, graph, load, options)
  load.signal.throwIfAborted()
  await bindSource()
  load.signal.throwIfAborted()

  const pageId = store.graph.getPages().at(0)?.id ?? store.graph.rootId
  load.update({ phase: 'populating-page', detail: store.graph.getNode(pageId)?.name ?? null })
  await store.switchPage(pageId, { preparation: load, partial: options.partial })
  load.signal.throwIfAborted()

  load.update({ phase: 'preparing-render', detail: store.state.documentName })
  await store.fitCurrentPageToViewport()
  if (!options.partial) return
  // A large first page shows its first artboards; the rest come in while the person works.
  packLoadedNodes(store.graph)
  store.streamPageLayers(pageId).catch((error: unknown) => {
    console.warn('[Document] Could not load the rest of the page', error)
  })
}

/** Reports a failed opening on its loader, unless closing the tab is what stopped it. */
export function failLoad(
  load: EditorPreparationHandle,
  code: 'read-failed' | 'decode-failed',
  error: unknown,
  retryable = true
): void {
  if (!load.signal.aborted) load.fail({ code, message: errorFacts(error).message, retryable })
}

/** A tab added for a file that then failed to open goes; one that was there before stays. */
export async function dropFailedSession({ store, created }: OpeningSession): Promise<void> {
  const tab = created ? getTabForStore(store) : undefined
  if (tab) await closeTab(tab.id)
}

import { createEditor, type Editor } from '@kalka/core/editor'
import type { SceneGraph } from '@kalka/scene-graph'

import { loadFont } from '@/app/editor/fonts'
import type { EditorPreparationHandle } from '@/app/editor/preparation/controller'

export interface ApplyImportedDocumentOptions {
  /**
   * The first page is shown next on a canvas that lays it out as it shows it, as the DOM canvas
   * does, so it needs no layout first. Only for documents that hold their geometry, as `.fig`
   * files do.
   */
  laidOutOnCanvas?: boolean
  /**
   * Show the first artboards of a large first page as soon as they load, then add the rest a few
   * at a time with `streamPageLayers`. Only for `.fig` files read a few artboards at a time.
   */
  partial?: boolean
}

/** Loads a document's first page, its layers, fonts and layout, in an editor of its own. */
async function prepareFirstPage(
  graph: SceneGraph,
  load: EditorPreparationHandle | undefined,
  options: ApplyImportedDocumentOptions
): Promise<void> {
  const page = graph.getPages().at(0)
  load?.update({ phase: 'populating-page', detail: page?.name ?? null })
  const offstage = createEditor({ graph, loadFont, skipInitialGraphSetup: true })
  try {
    const reporting = load && { signal: load.signal, onProgress: load.update.bind(load) }
    const firstPageId = page?.id ?? graph.rootId
    const prepared = await offstage.preparePage(firstPageId, { ...options, ...reporting })
    load?.signal.throwIfAborted()
    if (!prepared) throw new Error('Imported page preparation was superseded')
  } finally {
    offstage.dispose()
  }
}

/**
 * Replaces the document an editor holds. The new one is prepared out of sight first, so a load
 * that fails or is cancelled leaves the editor as it was.
 */
export async function applyImportedDocument(
  editor: Editor,
  imported: SceneGraph,
  load?: EditorPreparationHandle,
  options: ApplyImportedDocumentOptions = {}
): Promise<void> {
  await prepareFirstPage(imported, load, options)
  editor.replaceGraph(imported)
  editor.undo.clear()
  editor.clearSelection()
}

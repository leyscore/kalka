import type { Editor, EditorState } from '@kalka/core/editor'
import { readFigFile } from '@kalka/core/io/formats/fig'
import type { SceneGraph } from '@kalka/scene-graph'

import { applyImportedDocument } from '@/app/document/io/imported-document'
import { readKalkaFolderAsFile } from '@/app/document/io/kalka-folder'
import { carryOutLoad } from '@/app/document/io/load'
import { readKalkaDocument } from '@/app/document/io/open'
import type { DocumentPlace } from '@/app/document/io/place'
import type { EditorPreparationController } from '@/app/editor/preparation/controller'
import { notificationMessages } from '@/app/i18n/notifications'
import { isTauri } from '@/app/tauri/env'

/** The file at a place, or null when this app cannot read it back. */
async function fileAt(place: DocumentPlace): Promise<File | null> {
  if (place.kind === 'folder') return isTauri() ? readKalkaFolderAsFile(place.path) : null
  if (place.kind !== 'file') return null
  if (place.path && isTauri()) {
    const { readFile } = await import('@tauri-apps/plugin-fs')
    return new File([await readFile(place.path)], place.name)
  }
  return place.handle ? place.handle.getFile() : null
}

/** The document as the place holds it now, or null when nothing there can be read back. */
export async function readFromPlace(
  place: DocumentPlace,
  signal?: AbortSignal
): Promise<SceneGraph | null> {
  signal?.throwIfAborted()
  const file = await fileAt(place)
  signal?.throwIfAborted()
  if (!file) return null
  if (place.kind === 'file' && place.format === 'fig')
    return readFigFile(file, { populate: 'first-page', signal })
  return readKalkaDocument(file)
}

/** Remembers the page and view shown; the function it returns shows them again. */
function rememberView(editor: Editor, state: EditorState): () => void {
  const { panX, panY, zoom, currentPageId } = state
  return () => {
    editor.clearSelection()
    const { graph } = editor
    const page = graph.getNode(currentPageId) ?? graph.getPages().at(0)
    Object.assign(state, { panX, panY, zoom, currentPageId: page?.id ?? graph.rootId })
  }
}

interface ReloadOptions {
  editor: Editor
  state: EditorState & { documentName: string }
  place: () => DocumentPlace
  markDocumentSaved: () => void
  preparationController: EditorPreparationController
}

/** Reads the document again from where it is saved, keeping the page and view shown. */
export async function reloadDocument(options: ReloadOptions): Promise<void> {
  const { editor, state, markDocumentSaved, preparationController } = options
  const place = options.place()
  const name = state.documentName
  const load = preparationController.begin({ kind: 'document-reload', subject: name })
  const format =
    place.kind === 'folder' || (place.kind === 'file' && place.format === 'kalka') ? 'kalka' : 'fig'
  const say = (error: string) => notificationMessages.get().openFileFailed({ name, error })
  await carryOutLoad(load, { operation: 'open', format, say }, async () => {
    const showSameView = rememberView(editor, state)
    load.update({ phase: 'reading', detail: name })
    const graph = await readFromPlace(place, load.signal)
    if (!graph) return
    await applyImportedDocument(editor, graph, load)
    showSameView()
    editor.requestRender()
    markDocumentSaved()
  })
}

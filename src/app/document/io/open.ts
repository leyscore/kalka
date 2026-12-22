import type { Editor } from '@kalka/core/editor'
import type { SceneGraph } from '@kalka/scene-graph'

import { readFigDocument } from '@/app/document/io/fig'
import { applyImportedDocument } from '@/app/document/io/imported-document'
import { carryOutLoad, type LoadOutcome } from '@/app/document/io/load'
import type { SingleFileFormat } from '@/app/document/io/place'
import { nextFrame } from '@/app/document/io/viewport'
import type { EditorPreparationController } from '@/app/editor/preparation/controller'
import type { EditorPreparationHandle } from '@/app/editor/preparation/types'
import { notificationMessages } from '@/app/i18n/notifications'

/** What opening a document into this editor needs of it. */
export interface OpeningEditor {
  editor: Editor
  state: { documentName: string }
  preparationController: EditorPreparationController
  setDocumentSource: (
    fileName: string,
    format: string,
    handle?: FileSystemFileHandle,
    path?: string
  ) => void
  /** Shows the page whole. */
  fitCurrentPageToViewport: () => Promise<void>
  /** Shows the page's first screen; see `fitPageTop`. */
  fitPageTopToViewport: () => Promise<void>
}

/** A document that was read, and what is said of it once it is in the editor. */
export interface ReadDocument {
  graph: SceneGraph
  documentName: string
  source: { fileName: string; format: string; handle?: FileSystemFileHandle; path?: string }
  /** Opens on the page's first screen rather than the whole page fitted. */
  frameTop?: boolean
}

/** Puts a document that was read in the editor, tied to its source, and shows its first page. */
export async function placeInEditor(
  into: OpeningEditor,
  { graph, documentName, source, frameTop }: ReadDocument,
  load: EditorPreparationHandle
): Promise<void> {
  await applyImportedDocument(into.editor, graph, load)
  into.state.documentName = documentName
  into.setDocumentSource(source.fileName, source.format, source.handle, source.path)
  await (frameTop ? into.fitPageTopToViewport() : into.fitCurrentPageToViewport())
  load.update({ phase: 'preparing-render', detail: documentName })
  into.editor.requestRender()
}

export async function readKalkaDocument(file: Blob): Promise<SceneGraph> {
  const { readKalkaArchive } = await import('@kalka/core/io/formats/kalka')
  return readKalkaArchive(new Uint8Array(await file.arrayBuffer()))
}

/** Opens a `.fig` file, decoded off the main thread, or a `.kalka` archive, in this editor. */
export function openDocumentFile(
  into: OpeningEditor,
  format: SingleFileFormat,
  file: File,
  handle?: FileSystemFileHandle,
  path?: string
): Promise<LoadOutcome> {
  const { name } = file
  const load = into.preparationController.begin({ kind: 'document-open', subject: name })
  const say = (error: string) => notificationMessages.get().openFileFailed({ name, error })
  return carryOutLoad(load, { operation: 'open', format, say }, async () => {
    load.update({ phase: 'reading', detail: name })
    await nextFrame()
    load.update({ phase: 'decoding', detail: name })
    const graph = await (format === 'kalka'
      ? readKalkaDocument(file)
      : readFigDocument(file, load.signal))
    await nextFrame()
    load.update({ phase: 'materializing', detail: name })
    const documentName = name.replace(/\.(?:fig|kalka)$/i, '')
    const source = { fileName: name, format, handle, path }
    await placeInEditor(into, { graph, documentName, source }, load)
  })
}

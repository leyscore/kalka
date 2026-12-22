import { describeDiagnosticError, recordDocumentFailure } from '@/app/diagnostics'
import type { DocumentContents } from '@/app/document/io/contents'
import { writeKalkaFolderFiles } from '@/app/document/io/kalka-folder'
import { isWritablePlace, type DocumentPlace } from '@/app/document/io/place'
import { createTaskQueue } from '@/app/runtime/mutex'
import { saveForUpload } from '@/app/storage/sync'

/** Builds what the place holds, and returns the step that puts it there. */
async function prepareWrite(
  place: DocumentPlace,
  contents: DocumentContents,
  documentName: string
): Promise<() => Promise<unknown>> {
  if (place.kind === 'folder') {
    const files = await contents.folder(place.path)
    return () => writeKalkaFolderFiles(place.path, files)
  }
  if (place.kind === 'storage') {
    const { providerId, documentId } = place.binding
    const file = await contents.file('fig')
    return () => saveForUpload({ providerId, id: documentId, name: documentName, file })
  }
  if (place.kind !== 'file') throw new Error(`A document cannot be written to: ${place.kind}`)

  const bytes = await contents.file(place.format)
  const { handle, path } = place
  if (handle) {
    return async () => {
      const file = await handle.createWritable()
      await file.write(new Uint8Array(bytes))
      await file.close()
    }
  }
  if (path === null) throw new Error('A file to write has neither a path nor a handle')
  return async () => {
    const { writeFile } = await import('@tauri-apps/plugin-fs')
    await writeFile(path, bytes)
  }
}

export interface PlaceWriterOptions {
  contents: DocumentContents
  documentName: () => string
  /** Called as the write starts and as it ends, for what watches the place for other apps. */
  onOwnWrite: () => void
}

/**
 * Writes the document where it is saved. False when this app cannot write there, such as a file
 * opened from a link. A save asked for during another, such as an autosave during a manual one,
 * starts when that one has ended: each then holds a newer state than the save before it, and two
 * never write one place at once.
 */
export function createPlaceWriter({ contents, documentName, onOwnWrite }: PlaceWriterOptions) {
  const inTurn = createTaskQueue()

  return async function writeTo(place: DocumentPlace): Promise<boolean> {
    if (!isWritablePlace(place)) return false
    await inTurn(async () => {
      const write = await prepareWrite(place, contents, documentName() || 'Untitled')
      onOwnWrite()
      try {
        await write()
      } catch (error) {
        const facts = describeDiagnosticError(error)
        recordDocumentFailure({ operation: 'save', format: 'fig', ...facts })
        throw error
      }
      onOwnWrite()
    })
    return true
  }
}

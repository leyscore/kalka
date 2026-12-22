import { describeDiagnosticError, recordDocumentFailure } from '@/app/diagnostics'
import type { DocumentContents } from '@/app/document/io/contents'
import { writeKalkaFolderFiles } from '@/app/document/io/kalka-folder'
import { isWritablePlace, type DocumentPlace } from '@/app/document/io/place'
import { saveForUpload } from '@/app/storage/sync'

/** One name per place, so two saves to the same one know of each other. */
function placeKey(place: DocumentPlace): unknown {
  switch (place.kind) {
    case 'storage':
      return `${place.binding.providerId}:${place.binding.documentId}`
    case 'folder':
      return place.path
    case 'file':
      return place.path ?? place.handle
    default:
      return null
  }
}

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
 * opened from a link.
 */
export function createPlaceWriter({ contents, documentName, onOwnWrite }: PlaceWriterOptions) {
  /** The newest revision each place was given, by its key. */
  const newest = new Map<unknown, number>()

  return async function writeTo(place: DocumentPlace, revision: number): Promise<boolean> {
    if (!isWritablePlace(place)) return false
    const key = placeKey(place)
    const write = await prepareWrite(place, contents, documentName() || 'Untitled')
    // Another save there, such as a manual one overlapping an autosave, may have written a newer
    // state while this one was built; the older state must not go over it.
    if (revision < (newest.get(key) ?? 0)) return true
    onOwnWrite()
    try {
      await write()
    } catch (error) {
      recordDocumentFailure({ operation: 'save', format: 'fig', ...describeDiagnosticError(error) })
      throw error
    }
    newest.set(key, Math.max(newest.get(key) ?? 0, revision))
    onOwnWrite()
    return true
  }
}

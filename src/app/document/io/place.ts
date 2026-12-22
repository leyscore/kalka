import { isKalkaFolderPath } from '@/app/document/io/kalka-folder'
import type { StorageDocumentBinding } from '@/app/integrations/storage/types'
import { isTauri } from '@/app/tauri/env'

/** What one file holds: a Figma file, or a Kalka folder zipped. */
export type SingleFileFormat = 'fig' | 'kalka'

/** A file on this device or the web, by its path or address, or by the handle a browser gives. */
export interface PlaceFile {
  kind: 'file'
  format: SingleFileFormat
  name: string
  path: string | null
  handle: FileSystemFileHandle | null
}

/** No file of its own to write, as for an imported page, so Save downloads a copy. */
export interface PlaceDownload {
  kind: 'download'
  format: SingleFileFormat
  name: string
}

/** Where Save puts a document. A document is in one place at a time. */
export type DocumentPlace =
  /** Nowhere yet, so Save asks. */
  | { kind: 'none' }
  | PlaceDownload
  | PlaceFile
  /** A Kalka folder on this computer, one file per page, image and font. */
  | { kind: 'folder'; path: string }
  | { kind: 'storage'; binding: StorageDocumentBinding }

/**
 * The file a document was opened from or last saved to, which tells whether it is open already.
 * It can be one that Save does not write, such as an HTML page.
 */
export type DocumentSourceIdentity = Readonly<{
  handle: FileSystemFileHandle | null
  path: string | null
}>

export const NO_SOURCE: DocumentSourceIdentity = { handle: null, path: null }

/** The last part of a path, as macOS, Linux or Windows writes it. */
function lastPart(path: string): string {
  return path.split(/[\\/]/).at(-1) ?? path
}

/** The document's name as its file's name gives it. */
export function documentNameOf(fileName: string): string {
  return fileName.replace(/\.(?:fig|kalka)$/i, '')
}

function formatOf(fileName: string): SingleFileFormat {
  return /\.kalka$/i.test(fileName) ? 'kalka' : 'fig'
}

export function fileAtPath(path: string): PlaceFile {
  const name = lastPart(path)
  return { kind: 'file', format: formatOf(name), name, path, handle: null }
}

export function fileOfHandle(handle: FileSystemFileHandle): PlaceFile {
  const { name } = handle
  return { kind: 'file', format: formatOf(name), name, path: null, handle }
}

/** A download under a name the person typed. */
export function downloadNamed(name: string): PlaceDownload {
  return { kind: 'download', format: formatOf(name), name }
}

/** What is known of a document that was just opened. */
export interface OpenedDocument {
  fileName: string
  /** The format it was read as: `fig` and `kalka` save back to where they came from. */
  format: string
  handle?: FileSystemFileHandle | null
  path?: string | null
}

/** Where an opened document saves: back to its file, or a `.fig` download for other formats. */
export function placeOfOpened(opened: OpenedDocument): DocumentPlace {
  const { fileName, format, handle = null, path = null } = opened
  if (format !== 'fig' && format !== 'kalka')
    return { kind: 'download', format: 'fig', name: fileName.replace(/\.[^.]+$/, '.fig') }
  // A Kalka folder opens as the `.kalka` file it zips to, with the folder as its path.
  if (format === 'kalka' && path && isKalkaFolderPath(path)) return { kind: 'folder', path }
  if (!handle && !path) return { kind: 'download', format, name: fileName }
  return { kind: 'file', format, name: fileName, path, handle }
}

/** The path the document saves to, for what finds a document by it. */
export function placePath(place: DocumentPlace): string | null {
  return place.kind === 'file' || place.kind === 'folder' ? place.path : null
}

/** Whether the document has somewhere of its own that Save writes, rather than asks for. */
export function hasOwnPlace(place: DocumentPlace): boolean {
  return place.kind !== 'none' && place.kind !== 'download'
}

/**
 * Whether this app can write the place. A browser cannot write a path, such as the address of a
 * file opened from a link.
 */
export function isWritablePlace(place: DocumentPlace): boolean {
  if (place.kind === 'storage') return true
  if (place.kind === 'folder') return isTauri()
  return place.kind === 'file' && (place.handle !== null || (place.path !== null && isTauri()))
}

/** The source a document has once it is saved to `place`. */
export function sourceOfPlace(place: DocumentPlace): DocumentSourceIdentity {
  if (place.kind === 'file') return { handle: place.handle, path: place.path }
  return place.kind === 'folder' ? { handle: null, path: place.path } : NO_SOURCE
}

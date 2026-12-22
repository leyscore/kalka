import { useLocalStorage } from '@vueuse/core'
import { computed } from 'vue'

import type { StorageDocumentBinding, StorageProviderID } from '@/app/integrations/storage'

import { clearRecentFileThumbnails } from './thumbnails'

/** How many documents Home and the Open Recent menu go back. */
const LIMIT = 10

interface Remembered<Kind extends string> {
  /** Names the document across launches: its kind, then where it is. */
  id: string
  kind: Kind
  name: string
  /** When it was last opened here. */
  updatedAt: string
}

export interface RecentLocalDocument extends Remembered<'local'> {
  path: string
}

export type RecentStorageDocument = Remembered<'storage'> & StorageDocumentBinding

/** A document on a Kalka server or Cloud workspace, by the server's address and its id there. */
export interface RecentServerDocument extends Remembered<'server'> {
  serverURL: string
  documentId: string
}

export type RecentDocument = RecentLocalDocument | RecentStorageDocument | RecentServerDocument

export const recentDocuments = useLocalStorage<RecentDocument[]>('kalka:recent-documents', [])

/** The documents opened last, the latest first, from every place. */
export const recentFiles = computed(() => recentDocuments.value.slice(0, LIMIT))

/** The paths among them, as the Open Recent menu lists them. */
export const recentLocalFilePaths = computed(() =>
  recentFiles.value.flatMap((recent) => (recent.kind === 'local' ? recent.path : []))
)

export function recentLocalFileAt(index: number): string | null {
  return recentLocalFilePaths.value[index] ?? null
}

const localId = (path: string) => `local:${path}`

function others(id: string): RecentDocument[] {
  return recentFiles.value.filter((recent) => recent.id !== id)
}

function putFirst(document: RecentDocument): void {
  recentDocuments.value = [document, ...others(document.id)].slice(0, LIMIT)
}

const now = () => new Date().toISOString()

export function rememberRecentFile(path: string): void {
  // The last part of a path written either way; a path ending in a separator has no name.
  const name = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
  putFirst({ id: localId(path), kind: 'local', path, name, updatedAt: now() })
}

export function rememberRecentStorageDocument(
  providerId: StorageProviderID,
  documentId: string,
  name: string
): void {
  const id = `storage:${providerId}:${documentId}`
  putFirst({ id, kind: 'storage', providerId, documentId, name, updatedAt: now() })
}

export function rememberRecentServerDocument(
  serverURL: string,
  documentId: string,
  name: string
): void {
  const id = `server:${serverURL}:${documentId}`
  putFirst({ id, kind: 'server', serverURL, documentId, name, updatedAt: now() })
}

export function forgetRecentDocument(id: string): void {
  recentDocuments.value = others(id)
}

export function forgetRecentFile(path: string): void {
  forgetRecentDocument(localId(path))
}

/** Empties the list and drops the pictures kept for it. */
export function clearRecentFiles(): Promise<void> {
  recentDocuments.value = []
  return clearRecentFileThumbnails()
}

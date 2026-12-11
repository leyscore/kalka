import type { DBSchema } from 'idb'

import type { InterVersion } from '@kalka/scene-graph'
import type { Rect } from '@kalka/scene-graph/primitives'

import {
  APP_DATABASE_NAMES,
  connectAppDatabase,
  defineAppDatabase,
  type AppDatabase
} from '@/app/storage/idb'

/** Documents whose first view is kept at most: those opened longest ago go first. */
const DOCUMENT_PREVIEW_ENTRIES = 40

/** A file as it was when its preview was taken: a changed file has another size or date. */
export interface DocumentFileIdentity {
  path: string
  size: number
  modifiedAt: number
}

/** What a document first shows once open: one picture of its first page's artboards. */
export interface DocumentPreview {
  /** What the view fits when the document opens, in canvas units. */
  fit: Rect
  /** What the picture covers, in canvas units. */
  bounds: Rect
  image: Blob
  /** The page's artboards, bottom first: what a click on the picture picks before layers exist. */
  artboards: PreviewArtboard[]
  /** Which Inter the document's text is set in, to draw its artboards before it is read. */
  inter: InterVersion
}

/** An artboard as a preview knows it: its layer's id and name, and where it lies. */
export interface PreviewArtboard extends Rect {
  id: string
  name: string
  /** The key of its display list, which draws it sharp at any zoom; absent where it has none. */
  list?: string
}

/** Bumped when what a preview keeps changes: one kept before is read as none. */
const PREVIEW_VERSION = 2

interface DocumentPreviewRow extends DocumentFileIdentity, DocumentPreview {
  /** Absent on a row kept before previews had versions. */
  version?: number
  usedAt: number
}

interface DocumentPreviewDatabase extends DBSchema {
  previews: {
    key: string
    value: DocumentPreviewRow
    indexes: { usedAt: number }
  }
}

const documentPreviewDatabase = defineAppDatabase<DocumentPreviewDatabase>({
  name: APP_DATABASE_NAMES.documentPreviews,
  version: 1,
  callbacks: {
    upgrade(database) {
      if (database.objectStoreNames.contains('previews')) return
      const store = database.createObjectStore('previews', { keyPath: 'path' })
      store.createIndex('usedAt', 'usedAt')
    }
  }
})

let connection: AppDatabase<DocumentPreviewDatabase> | null = null

function database(): AppDatabase<DocumentPreviewDatabase> {
  connection ??= connectAppDatabase(documentPreviewDatabase)
  return connection
}

/**
 * The preview kept of a file, shown while the file is read again; null when none is kept or
 * the file changed since. A regenerable cache: reading never throws.
 */
export async function readDocumentPreview(
  file: DocumentFileIdentity
): Promise<DocumentPreview | null> {
  if (typeof indexedDB === 'undefined') return null
  try {
    const db = await database().open()
    const row = await db.get('previews', file.path)
    if (row?.size !== file.size || row.modifiedAt !== file.modifiedAt) return null
    if (row.version !== PREVIEW_VERSION) return null
    return {
      fit: row.fit,
      bounds: row.bounds,
      image: row.image,
      artboards: row.artboards,
      inter: row.inter
    }
  } catch {
    return null
  }
}

/** Keeps a file's preview for the next time it opens, in place of the one kept for its path. */
export async function keepDocumentPreview(
  file: DocumentFileIdentity,
  preview: DocumentPreview
): Promise<void> {
  if (typeof indexedDB === 'undefined') return
  const db = await database().open()
  await db.put('previews', { ...file, ...preview, version: PREVIEW_VERSION, usedAt: Date.now() })
  const excess = (await db.count('previews')) - DOCUMENT_PREVIEW_ENTRIES
  if (excess <= 0) return
  const transaction = db.transaction('previews', 'readwrite')
  let cursor = await transaction.store.index('usedAt').openCursor()
  for (let left = excess; cursor && left > 0; left--) {
    await cursor.delete()
    cursor = await cursor.continue()
  }
  await transaction.done
}

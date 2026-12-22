import type { StorageDocument } from '@/app/integrations/storage'

import type { DocumentRow } from './row'

export interface Listing {
  /** What the workspace shows, the newest first. */
  documents: StorageDocument[]
  /** Listed there and unknown here. */
  unknown: StorageDocument[]
  /** Deleted here and no longer listed there: nothing is left to remember them for. */
  gone: string[]
}

/** A row as the workspace would list it. */
export function listedRow({ id, name, updatedAt }: DocumentRow): StorageDocument {
  return { id, name, updatedAt, metadataAuthoritative: true }
}

/**
 * The workspace as it will be once this device's work has reached it: documents saved here show
 * as they are here, and those deleted here do not show even while they are still listed there.
 */
export function mergeListing(rows: readonly DocumentRow[], remote: StorageDocument[]): Listing {
  const listed = new Map(remote.map((document) => [document.id, document]))
  const known = new Set(rows.map(({ id }) => id))
  const unknown = remote.filter(({ id }) => !known.has(id))
  const gone: string[] = []
  for (const row of rows) {
    if (row.tombstoned) {
      if (!listed.delete(row.id)) gone.push(row.id)
    } else if (row.syncStatus !== 'synced' || !listed.has(row.id)) {
      listed.set(row.id, listedRow(row))
    }
  }
  const documents = [...listed.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  return { documents, unknown, gone }
}

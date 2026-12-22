import type { StorageProviderID } from '@/app/integrations/storage'

/**
 * What this device knows of a stored document. Rows are in people's browsers under these names,
 * so a field can be added but never renamed.
 */
export interface DocumentRow {
  id: string
  providerId: StorageProviderID
  name: string
  updatedAt: string
  /** Counts the saves made here, so an upload can tell whether it sent the latest one. */
  revision: number
  /** `error` waits for someone to repair the connection; earlier versions also wrote `conflict`. */
  syncStatus: 'synced' | 'pending' | 'error' | 'conflict'
  lastSyncedAt: string | null
  lastSyncError: string | null
  /** Deleted here, and kept until the workspace no longer lists it. */
  tombstoned: boolean
  hasFig: boolean
  hasThumb: boolean
  /** Bytes of the document kept here; absent on rows written before sizes were. */
  figSize?: number
  lastOpenedAt?: string
}

/** A document to keep here, whether saved here or just downloaded. */
export interface DocumentToKeep {
  id: string
  providerId: StorageProviderID
  name: string
  file: Uint8Array
  /** Its picture; an empty one removes the picture kept, and none leaves it. */
  picture?: Uint8Array | null
  /** The date the workspace gave it, for a download. A save made here is dated now, and is due. */
  downloaded?: { updatedAt: string }
}

const now = () => new Date().toISOString()

/** The row of a document whose file is being kept, in place of the one it had. */
export function rowOfKept(
  { id, providerId, name, file, picture, downloaded }: DocumentToKeep,
  known: DocumentRow | undefined
): DocumentRow {
  const syncedAt = downloaded && (downloaded.updatedAt || now())
  return {
    // Whatever else is known stays, and above all that it was deleted: an autosave still under
    // way must not bring a document back.
    tombstoned: false,
    ...known,
    id,
    providerId,
    name,
    updatedAt: downloaded?.updatedAt ?? now(),
    revision: (known?.revision ?? 0) + 1,
    syncStatus: downloaded ? 'synced' : 'pending',
    lastSyncedAt: syncedAt ?? known?.lastSyncedAt ?? null,
    lastSyncError: downloaded ? null : (known?.lastSyncError ?? null),
    hasFig: true,
    figSize: file.byteLength,
    hasThumb: picture ? picture.byteLength > 0 : (known?.hasThumb ?? false)
  }
}

/** The row of a document the workspace lists and this device has never opened. */
export function rowOfListed(
  providerId: StorageProviderID,
  { id, name, updatedAt }: Pick<DocumentRow, 'id' | 'name' | 'updatedAt'>
): DocumentRow {
  return {
    id,
    providerId,
    name,
    updatedAt,
    revision: 1,
    syncStatus: 'synced',
    lastSyncedAt: updatedAt,
    lastSyncError: null,
    tombstoned: false,
    hasFig: false,
    hasThumb: false
  }
}

import {
  activeStorageProviderID,
  connectStorage,
  isStorageConfigured,
  type StorageAdapter
} from '@/app/integrations/storage'
import { trimKeptFiles, type DocumentRow, type LocalDocuments } from '@/app/storage/documents'
import { announceWorkspaceChange } from '@/app/storage/workspace/changes'

import { StorageSyncBlockedError, type SyncJob } from './job'

async function connect(providerId: string): Promise<StorageAdapter> {
  if (await isStorageConfigured(providerId)) return connectStorage(providerId)
  throw new StorageSyncBlockedError('Storage is not configured')
}

async function upload(
  storage: StorageAdapter,
  documents: LocalDocuments,
  row: DocumentRow,
  revision: number
): Promise<void> {
  const { id, name, updatedAt, providerId } = row
  // A later save has a job of its own, and a file forgotten since was already in the workspace.
  if (row.revision > revision || !row.hasFig) return
  const file = await documents.file(id)
  if (!file?.byteLength) throw new Error('Local document missing for sync')
  await storage.putDocument(id, file, { name, updatedAt })
  const current = await documents.revise(id, (now) =>
    now.revision === revision && !now.tombstoned
      ? { syncStatus: 'synced', lastSyncedAt: new Date().toISOString(), lastSyncError: null }
      : null
  )
  if (!current) return
  await trimKeptFiles(documents, id)
  announceWorkspaceChange(providerId)
}

/** Carries out one job in the workspace the document belongs to. */
export async function deliver(
  { canvasId: id, type, revision }: SyncJob,
  documents: LocalDocuments
): Promise<void> {
  const row = await documents.find(id)
  const storage = await connect(row?.providerId ?? activeStorageProviderID.value)
  if (type === 'deleteCanvas') {
    await storage.deleteDocument(id)
    // The row stays until the workspace stops listing the document: a listing asked for just
    // before would otherwise bring it back.
    await documents.revise(id, () => ({ syncStatus: 'synced', lastSyncError: null }))
    return
  }
  if (!row || row.tombstoned) return
  if (type === 'putCanvas') return upload(storage, documents, row, revision)
  const picture = await documents.picture(id)
  if (picture) await storage.putThumbnail?.(id, picture)
}

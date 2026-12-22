import {
  activeStorageProviderID,
  connectStorage,
  isStorageConfigured,
  type StorageDocument
} from '@/app/integrations/storage'
import { listedRow, localDocuments, mergeListing } from '@/app/storage/documents'

import { onWorkspaceChange } from './changes'

/**
 * The active workspace, as Home lists it. An answer for a workspace that is no longer the active
 * one is null: whoever asked is about to ask again.
 */
export function createStorageWorkspaceSource(onConfigured: (configured: boolean) => void) {
  const isActive = (workspace: string) => activeStorageProviderID.value === workspace

  /** Lists the workspace with what is kept of it here, and brings the latter up to date. */
  async function list(workspace: string, configured: boolean): Promise<StorageDocument[]> {
    const kept = localDocuments()
    const rows = (await kept.list()).filter(({ providerId }) => providerId === workspace)
    if (!configured) return rows.filter(({ tombstoned }) => !tombstoned).map(listedRow)
    const listing = mergeListing(rows, await connectStorage(workspace).listDocuments())
    await kept.remove(listing.gone)
    await kept.note(workspace, listing.unknown)
    return listing.documents
  }

  return {
    subscribe(listener: () => void): () => void {
      return onWorkspaceChange((workspace) => {
        if (isActive(workspace)) listener()
      })
    },

    async refresh(): Promise<StorageDocument[] | null> {
      const workspace = activeStorageProviderID.value
      const configured = await isStorageConfigured(workspace)
      const documents = await list(workspace, configured)
      if (!isActive(workspace)) return null
      onConfigured(configured)
      return documents
    },

    /** A document's picture, from here or else from the workspace, which is then kept here. */
    async loadPreview(id: string): Promise<Uint8Array | null> {
      const workspace = activeStorageProviderID.value
      const kept = await localDocuments().picture(id)
      if (kept?.byteLength) return kept
      const picture = await connectStorage(workspace).getThumbnail?.(id)
      if (!picture?.byteLength) return null
      if (isActive(workspace)) await localDocuments().keepPicture(id, picture)
      return picture
    }
  }
}

import {
  activeStorageProviderID,
  isStorageConfigured,
  type StorageDocumentBinding,
  type StorageProviderID
} from '@/app/integrations/storage'
import { rememberRecentStorageDocument } from '@/app/recent-files'
import { openSettings } from '@/app/settings/open'

interface SavableDocument {
  state: { documentName: string }
  saveFigFileToStorage(providerId: StorageProviderID): Promise<boolean>
  getStorageBinding(): StorageDocumentBinding | null
}

/** Adds a document to the workspace, or shows where to set one up; answers whether it was added. */
export async function saveDocumentToStorage(document: SavableDocument): Promise<boolean> {
  const workspace = activeStorageProviderID.value
  if (!(await isStorageConfigured(workspace))) {
    openSettings('storage')
    return false
  }
  if (!(await document.saveFigFileToStorage(workspace))) return false
  const saved = document.getStorageBinding()
  if (saved) {
    rememberRecentStorageDocument(workspace, saved.documentId, document.state.documentName)
  }
  return true
}

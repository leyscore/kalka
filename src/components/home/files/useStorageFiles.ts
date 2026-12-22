import { computed, ref } from 'vue'

import { useDocumentWorkspace, useI18n } from '@kalka/vue'

import { parseDocumentURL } from '@/app/home/start'
import {
  activeStorageProviderID,
  readStoragePreferences,
  storagePreferencesComplete,
  storageProviderRegistry,
  type StorageDocument
} from '@/app/integrations/storage'
import { errorFacts } from '@/app/runtime/error'
import { createStorageWorkspaceSource } from '@/app/storage/workspace/source'

/** The S3-compatible services told apart by their address; any other one is called S3. */
const KNOWN_HOSTS = [
  { host: /\.r2\.cloudflarestorage\.com$/, label: 'providerR2' },
  { host: /amazonaws\.com/, label: 'providerAmazonS3' },
  { host: /backblazeb2\.com/, label: 'providerBackblaze' },
  { host: /./, label: 'providerS3' }
] as const

/**
 * The storage workspace the team shares: its documents, kept up to date each minute, and where
 * they are. Home reads it even while it lists other files, since a recent one may come from there.
 */
export function useStorageFiles() {
  const { storage } = useI18n()
  const configured = ref(storagePreferencesComplete(activeStorageProviderID.value))
  const source = createStorageWorkspaceSource((snapshot) => {
    configured.value = snapshot.configured
  })
  const workspace = useDocumentWorkspace<StorageDocument>({
    source,
    refreshInterval: 60_000,
    previewConcurrency: 6
  })

  const place = computed(() => {
    const provider = activeStorageProviderID.value
    const { endpoint = '', bucket = '' } = readStoragePreferences(provider)
    const hostname = parseDocumentURL(endpoint)?.hostname ?? ''
    const known = KNOWN_HOSTS.find(({ host }) => host.test(hostname))
    return {
      label: known ? storage.value[known.label] : storageProviderRegistry.get(provider).label,
      bucket: bucket.trim()
    }
  })
  const problem = computed(() => {
    const error: unknown = workspace.error.value
    return error === null || error === undefined ? null : errorFacts(error).message
  })

  return {
    ...workspace,
    readPicture: (documentId: string) => source.loadPreview(documentId),
    configured,
    place,
    problem
  }
}

export type StorageFiles = ReturnType<typeof useStorageFiles>

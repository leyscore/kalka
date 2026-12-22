import { describeDiagnosticError, recordStorageFailure } from '@/app/diagnostics'
import type { EditorPreparationHandle } from '@/app/editor/preparation/types'
import { notificationMessages } from '@/app/i18n/notifications'
import {
  activeStorageProviderID,
  createActiveStorageAdapter,
  type StorageDocument,
  type StorageProviderID
} from '@/app/integrations/storage'
import { rememberRecentStorageDocument } from '@/app/recent-files'
import { errorFacts } from '@/app/runtime/error'
import { toast } from '@/app/shell/ui'
import { getLocalCanvasStore } from '@/app/storage/local-store'
import { seedStorageCanvasFromRemote } from '@/app/storage/sync/persist'

import { sessionToOpenIn } from '../start'
import { getTabsSnapshot, showTab, type Tab } from '../strip'
import { dropFailedSession, failLoad, FIG_ON_CANVAS, figFile, readFig, showDocument } from './show'

function tabOnStorage(providerId: StorageProviderID, documentId: string): Tab | undefined {
  return getTabsSnapshot().find(({ store }) => {
    const binding = store.getStorageBinding()
    return binding?.providerId === providerId && binding.documentId === documentId
  })
}

/**
 * The copy this computer keeps, unless the workspace has a newer one: changes still to upload
 * always win, and so does the local copy when the workspace cannot say when the document changed.
 */
async function readLocalCopy(
  { id, updatedAt, metadataAuthoritative }: StorageDocument,
  signal: AbortSignal
): Promise<Uint8Array | null> {
  const local = getLocalCanvasStore()
  const copy = await local.getMeta(id)
  signal.throwIfAborted()
  if (!copy?.hasFig) return null
  const outdated =
    copy.syncStatus === 'synced' && metadataAuthoritative && copy.updatedAt < updatedAt
  if (outdated) return null
  const bytes = await local.readFig(id)
  signal.throwIfAborted()
  return bytes
}

async function download(
  providerId: StorageProviderID,
  { id, name, updatedAt }: StorageDocument,
  load: EditorPreparationHandle
): Promise<Uint8Array> {
  const bytes = await createActiveStorageAdapter(providerId).getDocument(
    id,
    ({ transferredBytes, totalBytes }) =>
      load.update({
        phase: 'reading',
        detail: name,
        completed: transferredBytes,
        total: totalBytes,
        unit: 'bytes'
      }),
    load.signal
  )
  await seedStorageCanvasFromRemote({ providerId, canvasId: id, name, updatedAt, figBytes: bytes })
  load.signal.throwIfAborted()
  return bytes
}

function reportFailure(load: EditorPreparationHandle, name: string, error: unknown): void {
  if (load.signal.aborted) return
  const diagnostic = describeDiagnosticError(error)
  failLoad(load, 'read-failed', error, diagnostic.retryable ?? true)
  recordStorageFailure({ operation: 'download', ...diagnostic })
  toast.error(notificationMessages.get().openFileFailed({ name, error: errorFacts(error).message }))
}

/** Opens a document of the active storage workspace in a tab, or shows the tab that has it. */
export async function openStorageDocumentInNewTab(document: StorageDocument): Promise<void> {
  const { id, name } = document
  const providerId = activeStorageProviderID.value
  const opened = tabOnStorage(providerId, id)
  if (opened) {
    showTab(opened)
    rememberRecentStorageDocument(providerId, id, name)
    return
  }

  const session = sessionToOpenIn()
  const { store } = session
  store.state.documentName = name
  const load = store.preparationController.begin({ kind: 'storage-open', subject: name })
  try {
    load.update({ phase: 'reading', detail: name })
    const bytes =
      (await readLocalCopy(document, load.signal)) ?? (await download(providerId, document, load))
    load.update({ phase: 'decoding', detail: name })
    await showDocument(store, await readFig(figFile(name, bytes), load.signal), {
      ...FIG_ON_CANVAS,
      load,
      bindSource: () => store.setStorageDocumentSource({ providerId, documentId: id }, name)
    })
    rememberRecentStorageDocument(providerId, id, name)
    load.complete()
  } catch (error) {
    reportFailure(load, name, error)
    await dropFailedSession(session)
    throw error
  }
}

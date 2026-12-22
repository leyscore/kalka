import { once } from 'es-toolkit'

import { extractFigThumbnailFromReader } from '@kalka/fig'

import {
  describeDiagnosticError,
  recordStorageFailure,
  storageOperationForJob
} from '@/app/diagnostics'
import { errorFacts } from '@/app/runtime/error'
import {
  localDocuments,
  trimKeptFiles,
  type DocumentRow,
  type DocumentToKeep
} from '@/app/storage/documents'
import { announceWorkspaceChange } from '@/app/storage/workspace/changes'
import { IS_BROWSER } from '@/constants'

import { deliver } from './deliver'
import {
  afterFailure,
  newJob,
  NOT_BEFORE_REPAIRED,
  queued,
  StorageSyncBlockedError,
  type SyncJob
} from './job'
import { createDatabaseQueue, createMemoryQueue } from './queue'
import { createSyncWorker } from './worker'

const queue = once(() =>
  typeof indexedDB === 'undefined' ? createMemoryQueue() : createDatabaseQueue()
)

/** What a failure leaves on the document's row; a missing picture does not make it unsaved. */
function failureNote(
  job: SyncJob,
  next: SyncJob | null,
  error: unknown
): Partial<DocumentRow> | null {
  if (error instanceof StorageSyncBlockedError) return null
  const lastSyncError = errorFacts(error).message
  if (job.type === 'putThumb') return next ? null : { lastSyncError }
  const stuck = next?.nextAttemptAt === NOT_BEFORE_REPAIRED
  return { lastSyncError, syncStatus: stuck ? 'error' : 'pending' }
}

async function work(job: SyncJob): Promise<void> {
  const documents = localDocuments()
  let next: SyncJob | null = null
  try {
    await deliver(job, documents)
  } catch (error) {
    const { errorName, errorCode, retryable } = describeDiagnosticError(error)
    const operation = storageOperationForJob(job.type)
    recordStorageFailure({ operation, errorName, errorCode, retryable })
    next = afterFailure(job, error)
    const note = failureNote(job, next, error)
    if (note) {
      console.warn('[Storage sync] job failed:', job.type, job.canvasId, note.lastSyncError)
      await documents.revise(job.canvasId, () => note)
    }
  }
  // One that a later save replaced in the meantime is no longer in the queue, and stays out.
  await queue().change((jobs) =>
    jobs.flatMap((other) => (other.id === job.id ? (next ?? []) : other))
  )
}

const worker = once(() => {
  const wake = createSyncWorker({
    queue: queue(),
    work,
    isOnline: () => typeof navigator === 'undefined' || navigator.onLine
  })
  if (IS_BROWSER) window.addEventListener('online', () => void wake())
  return wake
})

/** Takes up the uploads a previous session left. */
export function startStorageSync(): Promise<void> {
  return worker()()
}

/** Tries everything again at once, for settings that were just repaired. */
export async function resumeStorageSync(): Promise<void> {
  const nextAttemptAt = Date.now()
  await queue().change((jobs) => jobs.map((job) => ({ ...job, nextAttemptAt })))
  void startStorageSync()
}

type SavedDocument = Omit<DocumentToKeep, 'picture' | 'downloaded'>

/** Saves a document here, which is all a save waits for, and leaves its upload to the queue. */
export async function saveForUpload(document: SavedDocument): Promise<void> {
  const { file } = document
  const picture = await extractFigThumbnailFromReader({
    size: file.byteLength,
    read: async (start, end) => file.subarray(start, end)
  })
  const { id, revision } = await localDocuments().keep({ ...document, picture })
  await queue().change((jobs) => queued(jobs, newJob('putCanvas', id, revision)))
  void startStorageSync()
  announceWorkspaceChange(document.providerId)
}

/** Keeps a document just downloaded, so that it opens at once the next time. */
export async function keepDownload(document: SavedDocument, updatedAt: string): Promise<void> {
  const documents = localDocuments()
  await documents.keep({ ...document, downloaded: { updatedAt } })
  await trimKeptFiles(documents, document.id)
}

import type { SyncJob } from '@/app/storage/sync/job'

export type StorageDiagnosticOperation = 'upload' | 'download' | 'delete' | 'list'

/** What a job left for the workspace is counted as; sending a picture is an upload too. */
export function storageOperationForJob(type: SyncJob['type']): StorageDiagnosticOperation {
  return type === 'deleteCanvas' ? 'delete' : 'upload'
}

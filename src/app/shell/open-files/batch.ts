import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'
import { openFileInNewTab } from '@/app/tabs'

import { assertReadable } from './formats'

/**
 * Opens a picked or dropped document in a new tab, rejecting formats Kalka cannot read.
 * A file system handle, when the browser provides one, lets the tab save back to the file.
 */
export async function openDesignFile(file: File, handle?: FileSystemFileHandle): Promise<void> {
  assertReadable(file.name)
  await openFileInNewTab(file, handle)
}

/** A document about to open: what to call it if it fails, and how it opens. */
export interface PendingDocument {
  name: string
  open: () => Promise<void>
}

function reportUnopened(name: string, cause: unknown) {
  console.error(`Failed to open ${name}:`, cause)
  const error = cause instanceof Error ? cause.message : String(cause)
  toast.error(notificationMessages.get().openFileFailed({ name, error }))
}

/** Opens documents one after the other; one that fails is reported and the rest go on. */
export async function openDocuments(documents: readonly PendingDocument[]): Promise<void> {
  for (const { name, open } of documents) {
    await open().catch((cause: unknown) => reportUnopened(name, cause))
  }
}

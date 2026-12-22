import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'
import { openFileInNewTab } from '@/app/tabs'

import { assertReadable } from './formats'

/** Throws for a format Kalka cannot read. With a `handle`, saving writes back to the same file. */
export async function openDesignFile(file: File, handle?: FileSystemFileHandle): Promise<void> {
  assertReadable(file.name)
  await openFileInNewTab(file, handle)
}

/** Opens documents one after the other. The person is told of those that fail; the others open. */
export async function openDesignFileBatch<T>(
  documents: Iterable<T>,
  nameOf: (document: T) => string,
  open: (document: T) => Promise<void>
): Promise<void> {
  for (const document of documents) {
    await open(document).catch((failure: unknown) => {
      const name = nameOf(document)
      console.error(`Failed to open ${name}:`, failure)
      const error = failure instanceof Error ? failure.message : String(failure)
      toast.error(notificationMessages.get().openFileFailed({ name, error }))
    })
  }
}

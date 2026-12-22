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

/** Opens several documents one after the other; one that fails is reported and the rest go on. */
export async function openDesignFileBatch<T>(
  items: Iterable<T>,
  displayName: (item: T) => string,
  openItem: (item: T) => Promise<void>
): Promise<void> {
  for (const item of items) {
    try {
      await openItem(item)
    } catch (error) {
      const name = displayName(item)
      const reason = error instanceof Error ? error.message : String(error)
      console.error(`Failed to open ${name}:`, error)
      toast.error(notificationMessages.get().openFileFailed({ name, error: reason }))
    }
  }
}

import type { ClipboardImageResolution, Editor } from '@kalka/core/editor'
import { filesMessages } from '@kalka/vue'

import { toast } from '@/app/shell/ui'

/**
 * Tells why images are missing from what was pasted: the web app may not fetch them from Figma,
 * and the desktop app tried and failed.
 */
export function notifyClipboardImageResolution(images: ClipboardImageResolution): void {
  const say = filesMessages.get()
  if (images.fetchAttempted) {
    const { missing: count } = images
    toast.error(
      count === 1 ? say.clipboardImageFetchFailed : say.clipboardImagesFetchFailed({ count })
    )
    return
  }
  const { total: count } = images
  toast.warning(
    count === 1 ? say.clipboardImageUnavailableWeb : say.clipboardImagesUnavailableWeb({ count })
  )
}

export function bindClipboardNotifications(editor: Editor): () => void {
  return editor.onEditorEvent('clipboard:images-missing', notifyClipboardImageResolution)
}

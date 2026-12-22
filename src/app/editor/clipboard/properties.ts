import type { EditorStore } from '@/app/editor/active-store'
import { designHTML, snapshotOf } from '@/app/editor/clipboard/last-copy'
import { readClipboardHTML } from '@/app/editor/clipboard/read'
import { systemClipboard } from '@/app/editor/clipboard/system'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'

/** Copy properties: the selection on the system clipboard, marked so Paste skips it, as in Figma. */
export async function copySelectionProperties(store: EditorStore) {
  if (store.state.selectedIds.size === 0) return
  const messages = notificationMessages.get()
  if (await systemClipboard().copy(store, { properties: true }))
    toast.info(messages.copiedProperties)
  else toast.error(messages.clipboardAccessBlocked)
}

/** Paste properties: the look of the one copied layer, from here, another tab, or Figma. */
export async function pasteClipboardProperties(store: EditorStore) {
  if (store.state.selectedIds.size === 0) return
  try {
    // As in Figma, the properties copied here paste here, even when the system clipboard has
    // since lost them or cannot be read back.
    const html = (await readClipboardHTML()) ?? designHTML(null)
    if (!html) {
      toast.error(notificationMessages.get().clipboardMissingDesignData)
      return
    }
    const snapshot = snapshotOf(html)
    if (snapshot) await store.pastePropertiesFromSnapshot(snapshot)
    else await store.pastePropertiesFromHTML(html)
  } catch (error) {
    console.warn('Paste properties failed', error)
    toast.error(notificationMessages.get().clipboardAccessBlocked)
  }
}

import { useClipboard } from '@vueuse/core'

import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'
import { writeTauriClipboardText } from '@/app/tauri/clipboard'
import { isTauri } from '@/app/tauri/env'

/** Copies text with `write`, or through the desktop app there, and says what was copied. */
async function copyAndSay(
  text: string | Promise<string>,
  format: string,
  write: () => Promise<unknown>
): Promise<void> {
  if (isTauri()) await writeTauriClipboardText(await text)
  else await write()
  toast.info(notificationMessages.get().copiedAs({ format }))
}

export function createTextClipboard() {
  const { copy } = useClipboard()
  return (text: string, label: string): Promise<void> => copyAndSay(text, label, () => copy(text))
}

/**
 * Copies text that is still being made. A browser accepts a copy only during the person's click,
 * so it is started at once with a promise of the text: Safari and Firefox would refuse one started
 * when the text is ready. A text that fails to be made copies nothing.
 */
export function copyPendingText(text: Promise<string>, label: string): Promise<void> {
  return copyAndSay(text, label, () => {
    const blob = text.then((ready) => new Blob([ready], { type: 'text/plain' }))
    return navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })])
  })
}

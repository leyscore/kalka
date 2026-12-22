import {
  readTauriClipboardText,
  writeTauriClipboardHTML,
  writeTauriClipboardText
} from '@/app/tauri/clipboard'

import { isDesignClipboardHTML } from '../html'
import type { ClipboardDevice } from './device'

/** The clipboard as the desktop app reaches it. It reads text only, which may be layers' HTML. */
export const desktopDevice: ClipboardDevice = {
  async write(copying) {
    const { html, plainText } = await copying
    if (html) return writeTauriClipboardHTML(html, plainText)
    return plainText !== '' && writeTauriClipboardText(plainText)
  },
  async read() {
    try {
      const text = (await readTauriClipboardText()) ?? ''
      return { html: isDesignClipboardHTML(text) ? text : '', text }
    } catch (error) {
      console.warn('[Clipboard] Could not read the clipboard:', error)
      return null
    }
  }
}

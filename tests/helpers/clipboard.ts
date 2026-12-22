import type { ClipboardPayload } from '@kalka/core/editor'

import type { ClipboardContents } from '@/app/editor/clipboard/last-copy'
import type { ClipboardDevice } from '@/app/editor/clipboard/system/device'

/** A computer's clipboard that already holds something, or that cannot be read. */
export function clipboardWith(contents: Partial<ClipboardContents> | null): ClipboardDevice {
  return {
    write: async (copying) => {
      await copying
      return true
    },
    read: async () => contents && { html: '', text: '', ...contents }
  }
}

/** A clipboard that refuses what is copied to it, once the copy is ready. */
export const fullClipboard: ClipboardDevice = {
  ...clipboardWith(null),
  write: async (copying) => {
    await copying
    return false
  }
}

/** Copied layers as Figma and Kalka write them. */
export function layersHTML(layers: string, about = 'about'): string {
  return `<span data-metadata="<!--(figmeta)${about}(/figmeta)-->"></span><span data-buffer="<!--(figma)${layers}(/figma)-->"></span>`
}

export function payloadOf(html: string, plainText = ''): ClipboardPayload {
  return { html, plainText }
}

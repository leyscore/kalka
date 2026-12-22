import type { Editor } from '@kalka/core/editor'

import { cutOnceCopied } from './cut'
import { lastCopiedHTML, rememberCopy } from './last-copy'
import { pasteClipboardHTML } from './paste'

/** Copy, cut and paste for the mobile toolbar, within Kalka only: it asks for no permission. */
export function createInAppClipboard(editor: Editor) {
  async function mobileCopy(): Promise<boolean> {
    const copied = await editor.prepareCopy()
    if (copied.html) rememberCopy(copied)
    return copied.html !== ''
  }
  return {
    mobileCopy,
    mobileCut: () => cutOnceCopied(editor, mobileCopy),
    async mobilePaste(): Promise<void> {
      const html = lastCopiedHTML()
      if (html) await pasteClipboardHTML(editor, html)
    }
  }
}

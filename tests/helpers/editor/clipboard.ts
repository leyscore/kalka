import { expect } from '@playwright/test'

import type { EditorSession } from './session'

/** What the system clipboard holds, one text per format. */
export type ClipboardFormats = Record<string, string>

/** Copying and pasting through the browser's real clipboard. */
export class ClipboardDesk {
  constructor(private readonly editor: EditorSession) {}

  /** Lets the page read the clipboard without asking. Call before the first copy. */
  allow(): Promise<void> {
    return this.editor.page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  }

  /** Reads every text format. Null while a write is under way, which makes a read fail. */
  read(): Promise<ClipboardFormats | null> {
    return this.editor.page.evaluate(async () => {
      try {
        const formats: Record<string, string> = {}
        for (const item of await navigator.clipboard.read()) {
          for (const type of item.types.filter((name) => name.startsWith('text/'))) {
            formats[type] = await (await item.getType(type)).text()
          }
        }
        return formats
      } catch {
        return null
      }
    })
  }

  /** Runs what copies, then waits until the layers are on the clipboard. */
  async afterCopying(copy: () => Promise<void>): Promise<ClipboardFormats> {
    await this.editor.page.evaluate(() => navigator.clipboard.writeText('nothing copied yet'))
    await copy()
    await expect.poll(async () => (await this.read())?.['text/html'] ?? '').not.toBe('')
    return (await this.read()) ?? {}
  }

  async copy(): Promise<void> {
    await this.afterCopying(() => this.editor.press('Mod+c'))
  }

  async cut(): Promise<void> {
    await this.afterCopying(() => this.editor.press('Mod+x'))
  }

  /** Pastes and waits for the pasted layer, which becomes the selection. */
  async paste(): Promise<void> {
    const before = await this.editor.selection()
    await this.editor.press('Mod+v')
    await expect.poll(() => this.editor.selection()).not.toEqual(before)
    await this.editor.canvas.waitForRender()
  }
}

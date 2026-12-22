import type { ClipboardPayload } from '@kalka/core/editor'

import type { ClipboardContents } from '../last-copy'

/** The computer's clipboard, reached through the browser or the desktop app. */
export interface ClipboardDevice {
  /**
   * Puts a copy there that may still be on its way: a browser only lets a page write while it
   * answers a click or a key, so the write starts before the layers are ready.
   */
  write(copying: Promise<ClipboardPayload>): Promise<boolean>
  /** What it holds, or null when it cannot be read. */
  read(): Promise<ClipboardContents | null>
}

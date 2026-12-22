import { readText, writeHtml, writeText } from '@tauri-apps/plugin-clipboard-manager'

import { isTauri } from '@/app/tauri/env'

/** Writes with the desktop app's clipboard, and tells whether there is one. */
const inDesktopApp =
  <Content extends string[]>(write: (...content: Content) => Promise<void>) =>
  async (...content: Content): Promise<boolean> => {
    const present = isTauri()
    if (present) await write(...content)
    return present
  }

/** Copies markup, with the text that programs without markup paste. */
export const writeTauriClipboardHTML = inDesktopApp((html: string, plainText: string) =>
  writeHtml(html, plainText)
)
export const writeTauriClipboardText = inDesktopApp((text: string) => writeText(text))

export async function readTauriClipboardText() {
  if (!isTauri()) return null
  return readText()
}

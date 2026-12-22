import { filesMessages } from '@kalka/vue'

import { pickBrowserSaveFile } from '@/app/document/io/capability'
import {
  downloadNamed,
  fileAtPath,
  fileOfHandle,
  type DocumentPlace,
  type PlaceDownload,
  type PlaceFile
} from '@/app/document/io/place'
import { isTauri } from '@/app/tauri/env'

const DEFAULT_NAME = 'Untitled.fig'

/** The formats Save As offers, for the desktop's dialog and the browser's. */
const FORMATS = [
  { name: 'Figma file', extension: 'fig', mime: 'application/octet-stream' },
  { name: 'Kalka file', extension: 'kalka', mime: 'application/zip' }
]

/** Whether the person closed a browser's picker, which rejects rather than answers nothing. */
export function isPickerCancelled(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

async function pickOnDesktop(): Promise<PlaceFile | null> {
  const { save } = await import('@tauri-apps/plugin-dialog')
  const path = await save({
    defaultPath: DEFAULT_NAME,
    filters: FORMATS.map(({ name, extension }) => ({ name, extensions: [extension] }))
  })
  return path ? fileAtPath(path) : null
}

/**
 * Asks where to save: a file on the desktop and in browsers that can write one, or the name of a
 * download elsewhere. Null when the person cancels.
 */
export async function pickSavePlace(
  current: DocumentPlace
): Promise<PlaceFile | PlaceDownload | null> {
  if (isTauri()) return pickOnDesktop()
  let handle: FileSystemFileHandle | null
  try {
    handle = await pickBrowserSaveFile({
      suggestedName: DEFAULT_NAME,
      types: FORMATS.map(({ name, extension, mime }) => ({
        description: name,
        accept: { [mime]: [`.${extension}`] }
      }))
    })
  } catch (error) {
    if (isPickerCancelled(error)) return null
    throw error
  }
  if (handle) return fileOfHandle(handle)
  const suggested = 'name' in current ? current.name : DEFAULT_NAME
  const name = prompt(filesMessages.get().saveAsPrompt, suggested)
  return name ? downloadNamed(name) : null
}

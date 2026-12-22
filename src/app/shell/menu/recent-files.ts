import { watch } from 'vue'

import {
  clearRecentFiles,
  forgetRecentFile,
  recentLocalFileAt,
  recentLocalFilePaths
} from '@/app/recent-files'
import { openFileFromPath } from '@/app/shell/menu/files'

const CLEAR_ID = 'clear-recent-files'
/** The native menu names each recent file by its place in the list: `open-recent:0`. */
const ITEM_ID = /^open-recent:(\d+)$/

/** Keeps the native Open Recent menu listing the files opened last. Desktop only. */
export function watchRecentFilesMenu(): void {
  watch(
    recentLocalFilePaths,
    async (paths) => {
      try {
        const { invoke } = await import('@tauri-apps/api/core')
        await invoke('set_recent_files', { paths })
      } catch (error) {
        console.warn('[Recent files] Failed to update the native menu', error)
      }
    },
    { immediate: true }
  )
}

async function openRecentFile(path: string): Promise<void> {
  try {
    await openFileFromPath(path)
  } catch (error) {
    forgetRecentFile(path)
    console.warn('[Recent files] Failed to open file', error)
  }
}

/** Runs an item of the native Open Recent menu. False when the item is not one of them. */
export function runRecentFilesItem(id: string): boolean {
  if (id === CLEAR_ID) {
    void clearRecentFiles()
    return true
  }
  const index = ITEM_ID.exec(id)?.[1]
  if (index === undefined) return false
  const path = recentLocalFileAt(Number(index))
  if (path) void openRecentFile(path)
  return true
}

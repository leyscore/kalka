import { watchBrowserFile, watchTauriFile, watchTauriFolder } from '@/app/document/io/watch-targets'
import { isTauri } from '@/app/tauri/env'

type FileWatchOptions = {
  getFilePath: () => string | null
  getFileHandle: () => FileSystemFileHandle | null
  /** Whether the path is a Kalka folder rather than a file. */
  isFolder: () => boolean
  getLastWriteTime: () => number
  reloadFromDisk: () => void
}

export function createFileWatcher({
  getFilePath,
  getFileHandle,
  isFolder,
  getLastWriteTime,
  reloadFromDisk
}: FileWatchOptions) {
  let unwatchFile: (() => void) | null = null

  function stopWatchingFile() {
    if (unwatchFile) {
      unwatchFile()
      unwatchFile = null
    }
  }

  async function startWatchingFile() {
    stopWatchingFile()
    const filePath = getFilePath()
    const fileHandle = getFileHandle()

    if (filePath && isTauri() && isFolder()) {
      unwatchFile = await watchTauriFolder(filePath, reloadFromDisk)
    } else if (filePath && isTauri()) {
      unwatchFile = await watchTauriFile(filePath, getLastWriteTime, reloadFromDisk)
    } else if (fileHandle) {
      unwatchFile = await watchBrowserFile(
        fileHandle,
        getFileHandle,
        getLastWriteTime,
        reloadFromDisk,
        stopWatchingFile
      )
    }
  }

  return { startWatchingFile, stopWatchingFile }
}

import { useIntervalFn } from '@vueuse/core'

import type { DocumentPlace } from '@/app/document/io/place'
import { isTauri } from '@/app/tauri/env'

/** A change seen this soon after a save of ours is that save. */
const OWN_WRITE_MS = 1000
/** How often a browser, which tells of no change, is asked for the file's date. */
const POLL_MS = 2000
/** How long the desktop waits for a burst of changes to end. */
const DESKTOP_DELAY_MS = 500

type StopWatching = () => void

async function watchPath(path: string, onModified: () => void): Promise<StopWatching> {
  const { watch } = await import('@tauri-apps/plugin-fs')
  return watch(
    path,
    ({ type }) => {
      if (typeof type === 'object' && 'modify' in type) onModified()
    },
    { delayMs: DESKTOP_DELAY_MS }
  )
}

async function watchHandle(
  handle: FileSystemFileHandle,
  onModified: () => void
): Promise<StopWatching> {
  let { lastModified } = await handle.getFile()
  const checkDate = async () => {
    try {
      const seen = (await handle.getFile()).lastModified
      if (seen <= lastModified) return
      lastModified = seen
      onModified()
    } catch {
      // The file moved, or the browser took the permission back: there is nothing left to follow.
      pause()
    }
  }
  const { pause } = useIntervalFn(() => void checkDate(), POLL_MS)
  return pause
}

/** Follows the file a document is saved in, for changes other apps make to it. */
export function createPlaceWatcher(onChangedOutside: () => void) {
  let ownWriteAt = 0
  /** Undoes the watch in place. Each watch has its own, so one that starts late knows it is over. */
  let current: { stop: StopWatching } | null = null

  function stop(): void {
    current?.stop()
    current = null
  }

  async function follow(place: DocumentPlace): Promise<void> {
    stop()
    // A Kalka folder is many files: it is read again when it is opened again.
    if (place.kind !== 'file') return
    const { handle, path } = place
    const watching = { stop: (): void => undefined }
    current = watching
    const changed = () => {
      if (current === watching && Date.now() - ownWriteAt >= OWN_WRITE_MS) onChangedOutside()
    }
    let release: StopWatching | null = null
    if (path && isTauri()) release = await watchPath(path, changed)
    else if (handle) release = await watchHandle(handle, changed)
    if (!release) return
    if (current === watching) watching.stop = release
    else release()
  }

  return {
    follow: (place: DocumentPlace): void => {
      follow(place).catch((error: unknown) => {
        console.warn('[Document] Could not watch the file for changes', error)
      })
    },
    stop,
    /** Tells a save of ours from a change of another app; a long one says so when it ends too. */
    noteOwnWrite: (): void => {
      ownWriteAt = Date.now()
    }
  }
}

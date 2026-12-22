import { existsSync, watch, type FSWatcher } from 'node:fs'
import { basename, dirname, sep } from 'node:path'

export type FileChange = 'modify' | 'remove'

/** Watches `folder`, reporting once the changes `counts` picks have been quiet for `delayMs`. */
function watchFolder(
  folder: string,
  { delayMs, recursive }: { delayMs: number; recursive: boolean },
  counts: (changed: string | null) => boolean,
  onSettled: () => void
): () => void {
  let timer: NodeJS.Timeout | null = null
  let watcher: FSWatcher | null = watch(folder, { recursive }, (_kind, changed) => {
    // Some platforms do not say which entry changed; then it may be any.
    if (!counts(changed === null ? null : changed.toString())) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      onSettled()
    }, delayMs)
  })
  // A watched folder that goes away reports an error; nothing else of the app may fail with it.
  watcher.on('error', () => stop())

  function stop() {
    if (timer) clearTimeout(timer)
    timer = null
    watcher?.close()
    watcher = null
  }
  return stop
}

/**
 * Reports changes to a file, at most once per `delayMs`. It watches the file's folder for its
 * name rather than the file itself: git, many editors and Kalka's own saves replace a file by
 * renaming a new one over it, and a watch on the file would follow the replaced copy and stay
 * silent from then on. A change reads as a removal when the file is gone once it settles.
 */
export function watchFileChanges(
  path: string,
  delayMs: number,
  onChange: (change: FileChange) => void
): () => void {
  const name = basename(path)
  return watchFolder(
    dirname(path),
    { delayMs, recursive: false },
    (changed) => changed === null || changed === name,
    () => onChange(existsSync(path) ? 'modify' : 'remove')
  )
}

/**
 * Reports changes to anything in a folder and the folders inside it, once they have been quiet
 * for `delayMs`: git moving to another branch writes many files. Hidden entries, such as `.git`
 * and the folder a save stages its files in, do not count.
 */
export function watchFolderChanges(
  path: string,
  delayMs: number,
  onChange: (change: FileChange) => void
): () => void {
  return watchFolder(
    path,
    { delayMs, recursive: true },
    (changed) => changed === null || !changed.split(sep).some((part) => part.startsWith('.')),
    () => onChange(existsSync(path) ? 'modify' : 'remove')
  )
}

import { extractFigThumbnailFromReader } from '@kalka/fig'

import { readCacheBytes, removeCachePrefix, writeCacheBytes } from '@/app/cache'
import { isTauri } from '@/app/tauri/env'

/** The folder of kept pictures; its version changes with how they are drawn. */
const FOLDER = 'recent-file-thumbnails/v2'

const isFig = (path: string) => /\.fig$/i.test(path)

/**
 * What a picture was drawn from: a `.fig` as it was, so a saved file is pictured again. A Kalka
 * folder keeps its date when a file inside changes, so its picture goes by the path and each save
 * replaces it.
 */
async function fileVersion(path: string): Promise<string> {
  if (!isFig(path)) return path
  try {
    const { stat } = await import('@tauri-apps/plugin-fs')
    const { size, mtime } = await stat(path)
    return [path, size, mtime?.getTime() ?? 0].join('\0')
  } catch (error) {
    // The path alone still finds a picture, if an older one, when the file cannot be looked at.
    console.warn('[Recent files] Could not read the date of a file for its picture', error)
    return path
  }
}

async function pictureKey(path: string): Promise<string> {
  const version = new TextEncoder().encode(await fileVersion(path))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', version))
  const name = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${FOLDER}/${name}.png`
}

/** The picture kept of a file, in the desktop app; the web app keeps none. */
export async function loadCachedRecentFileThumbnail(path: string): Promise<Uint8Array | null> {
  const kept = isTauri() ? await readCacheBytes(await pictureKey(path)) : null
  return kept && new Uint8Array(kept)
}

export async function cacheRecentFileThumbnail(path: string, png: Uint8Array): Promise<void> {
  if (isTauri()) await writeCacheBytes(await pictureKey(path), Uint8Array.from(png).buffer)
}

export function clearRecentFileThumbnails(): Promise<void> {
  return removeCachePrefix(FOLDER)
}

/** The thumbnail a `.fig` file carries, from the few ranges that hold it, not the whole file. */
async function readEmbeddedThumbnail(path: string): Promise<Uint8Array | null> {
  const { open, SeekMode } = await import('@tauri-apps/plugin-fs')
  const file = await open(path, { read: true })

  async function read(start: number, end: number): Promise<Uint8Array> {
    await file.seek(start, SeekMode.Start)
    const range = new Uint8Array(end - start)
    let filled = 0
    while (filled < range.length) {
      const count = await file.read(range.subarray(filled))
      // The file ends before the range does.
      if (count === null) return range.subarray(0, filled)
      filled += count
    }
    return range
  }

  try {
    const { size } = await file.stat()
    return await extractFigThumbnailFromReader({ size, read })
  } finally {
    await file.close()
  }
}

/**
 * A file's picture for Home: the one Kalka drew, of a `.fig` file's cover or of a Kalka file, or
 * the one a `.fig` file carries.
 */
export async function loadRecentFileThumbnail(path: string): Promise<Uint8Array | null> {
  const kept = await loadCachedRecentFileThumbnail(path)
  return kept ?? (isTauri() && isFig(path) ? readEmbeddedThumbnail(path) : null)
}

import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'

import {
  KALKA_PROJECT_FILE,
  keepUnchangedKalkaFiles,
  writeKalkaFolder,
  type KalkaFile
} from '@kalka/core/io/formats/kalka'
import type { SceneGraph } from '@kalka/scene-graph'

/** A file by its path inside a folder, with `/` between the parts. */
type FolderFile = Pick<KalkaFile, 'path'> & { content: string | Uint8Array }

/** The file of a page, which a folder is read from even when `project.json` does not name it. */
const PAGE_FILE = /^pages\/[^/]+\.html$/

export async function isFolder(path: string): Promise<boolean> {
  const stats = await stat(path).catch(() => null)
  return stats?.isDirectory() ?? false
}

/** The files under `folder`, by their path inside it, which `/` separates on every system. */
export async function readFolderFiles(folder: string): Promise<Map<string, Uint8Array>> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true })
  const files = new Map<string, Uint8Array>()
  for (const entry of entries.filter((candidate) => candidate.isFile())) {
    const path = join(entry.parentPath, entry.name)
    const content = await readFile(path)
    files.set(relative(folder, path).replaceAll(sep, '/'), new Uint8Array(content))
  }
  return files
}

/** Writes files under `folder`, with the folders they need. */
export async function writeFolderFiles(
  folder: string,
  files: readonly FolderFile[]
): Promise<void> {
  for (const { path, content } of files) {
    const target = join(folder, ...path.split('/'))
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, content)
  }
}

/**
 * Saves a document as a Kalka folder. In a folder that exists, what the document did not change
 * keeps its bytes, hand edits included, and a file that is already right is not written. As in the
 * app, the file of a page that is gone or renamed goes too: it would be read back as one more page.
 */
export async function saveKalkaFolder(folder: string, graph: SceneGraph): Promise<void> {
  const files = await writeKalkaFolder(graph)
  if (!(await isFolder(folder))) return writeFolderFiles(folder, files)

  const onDisk = await readFolderFiles(folder)
  const changed = keepUnchangedKalkaFiles(graph, files, onDisk).filter(({ path, content }) => {
    const current = onDisk.get(path)
    return !current || !Buffer.from(current).equals(Buffer.from(content))
  })
  await writeFolderFiles(folder, changed)
  if (!onDisk.has(KALKA_PROJECT_FILE)) return
  // Without case: a disk that ignores it has one file under both names.
  const written = new Set(files.map(({ path }) => path.toLowerCase()))
  const gone = [...onDisk.keys()].filter(
    (path) => PAGE_FILE.test(path) && !written.has(path.toLowerCase())
  )
  for (const path of gone) await rm(join(folder, ...path.split('/')))
}

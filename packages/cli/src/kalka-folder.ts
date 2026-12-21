import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'

import {
  keepUnchangedKalkaFiles,
  writeKalkaFolder,
  type KalkaFile
} from '@kalka/core/io/formats/kalka'
import type { SceneGraph } from '@kalka/scene-graph'

/** A file by its path inside a folder, with `/` between the parts. */
type FolderFile = Pick<KalkaFile, 'path'> & { content: string | Uint8Array }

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
 * keeps its bytes, hand edits included, and a file that is already right is not written.
 */
export async function saveKalkaFolder(folder: string, graph: SceneGraph): Promise<void> {
  const files = await writeKalkaFolder(graph)
  if (!(await isFolder(folder))) return writeFolderFiles(folder, files)

  const onDisk = await readFolderFiles(folder)
  const changed = keepUnchangedKalkaFiles(graph, files, onDisk).filter(({ path, content }) => {
    const current = onDisk.get(path)
    return !current || !Buffer.from(current).equals(Buffer.from(content))
  })
  return writeFolderFiles(folder, changed)
}

import { writeFile } from 'node:fs/promises'
import { extname } from 'node:path'

import { writeKalkaArchive } from '@kalka/core/io/formats/kalka'
import { computeAllLayouts } from '@kalka/core/layout'
import type { SceneGraph } from '@kalka/scene-graph'

import { dim, warn } from '#cli/format'
import { io } from '#cli/headless'
import { isFolder, saveKalkaFolder } from '#cli/kalka-folder'

/** Saves a document in a format of the registry, and returns what the format could not carry. */
export async function saveAs(
  graph: SceneGraph,
  format: string,
  path: string
): Promise<readonly string[] | undefined> {
  const { data, warnings } = await io.writeDocument(format, graph)
  await writeFile(path, data as Uint8Array)
  return warnings
}

/**
 * Saves a document in the format its path names: a Kalka folder for a folder or a path without an
 * extension, a `.kalka` file, or else a `.fig`.
 */
export async function saveDocument(graph: SceneGraph, path: string): Promise<void> {
  const extension = extname(path).toLowerCase()
  if (extension === '' || (await isFolder(path))) await saveKalkaFolder(path, graph)
  else if (extension === '.kalka') await writeFile(path, await writeKalkaArchive(graph))
  else await saveAs(graph, 'fig', path)
}

interface SaveArgs {
  file?: string
  write?: boolean
  output?: string
}

/** Where `--write` and `--output` say to save, if they do. */
export function savePath({ file, write, output }: SaveArgs): string | undefined {
  return output || (write ? file : undefined)
}

/**
 * Saves what a command changed where its options say, or prints `notSaved` when they do not. The
 * messages go to stderr, and `quiet` leaves them out.
 */
export async function saveChanges(
  graph: SceneGraph,
  args: SaveArgs,
  { notSaved, quiet = false }: { notSaved?: string; quiet?: boolean }
): Promise<void> {
  const path = savePath(args)
  if (path) {
    // What was edited last is laid out too; the rest already is.
    computeAllLayouts(graph)
    await saveDocument(graph, path)
  }
  if (quiet) return
  if (path) console.error(dim(`Written to ${path}`))
  else if (notSaved) console.error(warn(notSaved))
}

import { existsSync, watch } from 'node:fs'
import fs from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'

import { uniq } from 'es-toolkit/array'

/**
 * The documents that the arguments name. One that exists is that file, whatever its name looks
 * like. Any other is a glob pattern: `glob()` alone knows which signs make one, so nothing here
 * guesses.
 */
export async function findDocuments(patterns: readonly string[]): Promise<string[]> {
  const documents: string[] = []
  for (const pattern of patterns) {
    if (existsSync(pattern)) documents.push(pattern)
    else documents.push(...(await matching(pattern)))
  }
  return uniq(documents)
}

async function matching(pattern: string): Promise<string[]> {
  // Read off the module: Node 20 has no `glob`, and importing it by name would stop every command.
  if (typeof fs.glob !== 'function') throw new Error('Glob patterns need Node.js 22 or later.')
  const matches = await Array.fromAsync(fs.glob(pattern))
  if (matches.length > 0) return matches.sort()
  throw new Error(`No documents match ${pattern}.`)
}

/** How long a file has to stay as it is before it counts as saved. */
const SETTLED_MS = 200

/**
 * Calls `onSave` each time one of the documents is saved, one call at a time: documents exported
 * to the same folder share its manifest. It watches their folders, since an editor may save by
 * putting another file in place of the one it opened.
 */
export function watchDocuments(
  documents: readonly string[],
  onSave: (document: string) => Promise<void>
): void {
  let exporting = Promise.resolve()
  const exportNext = (document: string) => {
    exporting = exporting.then(() => onSave(document))
  }
  const settling = new Map<string, ReturnType<typeof setTimeout>>()
  const byPath = new Map(documents.map((document) => [resolve(document), document]))
  for (const folder of uniq([...byPath.keys()].map((path) => dirname(path)))) {
    watch(folder, (_event, name) => {
      const document = name ? byPath.get(resolve(folder, basename(name))) : undefined
      if (!document) return
      clearTimeout(settling.get(document))
      settling.set(
        document,
        setTimeout(() => exportNext(document), SETTLED_MS)
      )
    })
  }
}

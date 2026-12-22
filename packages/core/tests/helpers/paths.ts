import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The repository's root: the first folder up from `from` that has a `bun.lock`. */
export function workspaceRoot(from = dirname(fileURLToPath(import.meta.url))): string {
  for (let dir = from; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'bun.lock'))) return dir
    if (dirname(dir) === dir) throw new Error(`No workspace root above ${from}`)
  }
}

/**
 * The files that several packages test with. A path, since a package cannot import from outside
 * itself.
 */
export const FIXTURES = join(workspaceRoot(), 'tests/fixtures')

/** The path of one of this package's own files. */
export function corePackagePath(...segments: string[]): string {
  return join(dirname(Bun.resolveSync('@kalka/core/package.json', import.meta.dir)), ...segments)
}

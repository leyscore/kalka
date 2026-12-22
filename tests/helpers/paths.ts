import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The workspace's folder: the nearest one above this file with a lockfile in it. */
function workspaceRoot(): string {
  let folder = dirname(fileURLToPath(import.meta.url))
  while (!existsSync(join(folder, 'bun.lock'))) {
    const above = dirname(folder)
    if (above === folder) throw new Error('These tests are not in the workspace')
    folder = above
  }
  return folder
}

const under =
  (...folders: string[]) =>
  (...path: string[]) =>
    join(ROOT, ...folders, ...path)

const ROOT = workspaceRoot()

export const repoPath = under()
export const testPath = under('tests')
export const publicPath = under('public')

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
export const cliSourcePath = under('packages', 'cli', 'src')
export const testPath = under('tests')
export const publicPath = under('public')

/** Stops a test of the CLI, which imports the packages as they are published, before it fails oddly. */
export function requireBuiltWorkspacePackages(): void {
  if (existsSync(repoPath('packages/core/dist/index.js'))) return
  throw new Error('Build the packages the CLI uses first: bun run build:packages')
}

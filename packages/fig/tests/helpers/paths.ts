import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The nearest folder with the lockfile, which only the root of the workspace has. */
export function workspaceRoot(folder = dirname(fileURLToPath(import.meta.url))): string {
  if (existsSync(join(folder, 'bun.lock'))) return folder
  const above = dirname(folder)
  if (above === folder) throw new Error('These tests are not in the workspace')
  return workspaceRoot(above)
}

/** Shared archives live outside the package; this is the only path that reaches them. */
export const FIXTURES = join(workspaceRoot(), 'tests/fixtures')

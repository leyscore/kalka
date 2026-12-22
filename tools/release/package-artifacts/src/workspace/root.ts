import { existsSync } from 'node:fs'
import path from 'node:path'

import { workspaceFolders } from './folders.ts'

const LOCKFILE = 'bun.lock'

function closestLockfile(start: string): string {
  let folder = path.resolve(start)
  while (!existsSync(path.join(folder, LOCKFILE))) {
    const parent = path.dirname(folder)
    if (parent === folder) throw new Error(`No ${LOCKFILE} in ${start} or the folders above it`)
    folder = parent
  }
  return folder
}

/**
 * The root of the repository that holds `start`, or `explicit` relative to it. Command lines
 * resolve it once. The closest lockfile wins, so a Git worktree nested in another checkout is
 * its own root.
 */
export async function resolveWorkspaceRoot(start: string, explicit?: string): Promise<string> {
  const root = explicit ? path.resolve(start, explicit) : closestLockfile(start)
  await workspaceFolders(root)
  return root
}

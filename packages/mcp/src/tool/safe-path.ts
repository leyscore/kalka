import { lstat, readlink, realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, parse, resolve, sep } from 'node:path'

import { errorCode } from '#mcp/json'

/** Links in a row to follow, and missing folders to go up through, before giving up. */
const MAX_LINKS = 16
const MAX_MISSING_FOLDERS = 64

const NOT_THERE = new Set(['ENOENT', 'ENOTDIR', 'ELOOP'])

export interface SafePathResult {
  /** The path the client gave, made absolute: what to call the file in messages. */
  resolved: string
  /** Where the file really is, past every link: what to read and write. */
  realPath: string
}

/** What `find` gives, or `null` when there is nothing at the path. */
async function ifThere<Found>(find: () => Promise<Found>): Promise<Found | null> {
  try {
    return await find()
  } catch (error) {
    if (NOT_THERE.has(errorCode(error) ?? '')) return null
    throw error
  }
}

async function linkTarget(path: string): Promise<string | null> {
  const entry = await ifThere(() => lstat(path))
  return entry?.isSymbolicLink() ? resolve(dirname(path), await readlink(path)) : null
}

/**
 * Where a file at `path` is, or would be once written: the real path of the nearest folder that
 * exists, then the names still missing. A link to nothing is followed when it is the file itself.
 * As a folder on the way it is refused, because making that folder would follow it.
 */
async function realPathOf(path: string, links = 0): Promise<string> {
  if (links >= MAX_LINKS) {
    throw new Error(`Symlink resolution depth limit exceeded (possible circular symlinks): ${path}`)
  }
  const missing: string[] = []
  let current = resolve(path)
  while (missing.length <= MAX_MISSING_FOLDERS) {
    const here = current
    const real = await ifThere(() => realpath(here))
    if (real !== null) return join(real, ...missing)

    const target = await linkTarget(current)
    if (target !== null && missing.length > 0) {
      throw new Error(`Path is outside the allowed root: symlink at ${current}`)
    }
    if (target !== null) return realPathOf(target, links + 1)

    const parent = dirname(current)
    if (parent === current) return join(current, ...missing)
    missing.unshift(basename(current))
    current = parent
  }
  throw new Error(`Path resolution depth limit exceeded (possible circular symlinks): ${path}`)
}

/** A whole disk is no limit at all. */
function refuseWholeDisk(root: string, given: string) {
  if (root !== parse(root).root) return
  throw new Error(
    `Root path is too broad: "${given}" (resolved to "${root}"). ` +
      'Specify a narrower KALKA_MCP_ROOT directory.'
  )
}

/** The place `filePath` names, relative to `root` or absolute. Throws unless it is inside `root`. */
export async function resolveSafePath(filePath: string, root: string): Promise<SafePathResult> {
  refuseWholeDisk(resolve(root), root)
  const realRoot = await realPathOf(root)
  refuseWholeDisk(realRoot, root)

  const resolved = isAbsolute(filePath) ? resolve(filePath) : resolve(root, filePath)
  const realPath = await realPathOf(resolved)
  if (realPath !== realRoot && !realPath.startsWith(realRoot + sep)) {
    throw new Error(`Path is outside the allowed root: ${root}`)
  }
  return { resolved, realPath }
}

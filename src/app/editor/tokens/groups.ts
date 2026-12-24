/**
 * A slash in a token's name puts it in a group: `Brand/Primary` is `Primary` in `Brand`. Groups
 * exist only through those names, so everything about them is worked out from paths.
 */

export interface GroupEntry {
  path: string
  /** The last segment of the path. */
  label: string
  depth: number
  /** Tokens in the group, those of the groups inside it included. */
  count: number
}

/** A name's group, empty at the top level, and what is left of the name inside it. */
export function splitTokenName(name: string): { path: string; label: string } {
  const slash = name.lastIndexOf('/')
  return { path: name.slice(0, Math.max(slash, 0)), label: name.slice(slash + 1) }
}

export function nameInGroup(name: string, path: string): string {
  const { label } = splitTokenName(name)
  return path === '' ? label : `${path}/${label}`
}

/** A path as someone types it, without the spaces and empty segments around its slashes. */
export function cleanGroupPath(typed: string): string {
  return typed
    .split('/')
    .flatMap((segment) => segment.trim() || [])
    .join('/')
}

export function inGroup(path: string, ancestor: string): boolean {
  return `${path}/`.startsWith(`${ancestor}/`)
}

/** Every group and the ones around it, a parent ahead of its children, in list order. */
export function groupTree(
  groups: ReadonlyArray<{ path: string; rows: readonly unknown[] }>
): GroupEntry[] {
  const tree = new Map<string, GroupEntry>()
  for (const { path, rows } of groups) {
    if (path === '') continue
    let parent = ''
    for (const [depth, label] of path.split('/').entries()) {
      parent = depth === 0 ? label : `${parent}/${label}`
      const known = tree.get(parent)
      if (known) known.count += rows.length
      else tree.set(parent, { path: parent, label, depth, count: rows.length })
    }
  }
  return [...tree.values()]
}

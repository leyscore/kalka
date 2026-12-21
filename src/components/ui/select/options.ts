/**
 * Splits a list into consecutive groups by `group`, keeping the list's order: each group appears
 * where its first entry does, and entries without a group form the unnamed `''` group.
 */
export function groupInOrder<Entry extends { group?: string }>(
  entries: readonly Entry[]
): [group: string, entries: Entry[]][] {
  const groups = new Map<string, Entry[]>()
  for (const entry of entries) {
    const name = entry.group ?? ''
    const members = groups.get(name)
    if (members) members.push(entry)
    else groups.set(name, [entry])
  }
  return [...groups]
}

/**
 * The index a row step lands on in a grid of `columns` laid out from a flat list of `count`:
 * the same column one row up or down, held at the first and last entries. With nothing
 * highlighted (`from` is -1) any step starts at the first entry.
 */
export function stepRow(from: number, rows: number, columns: number, count: number): number {
  if (from === -1) return 0
  return Math.min(Math.max(from + rows * columns, 0), count - 1)
}

/**
 * Every parent a layer has been put under, with the move counter of the last time it was put
 * there. The highest counter is where the layer wants to be.
 */
export type ParentEntries = ReadonlyMap<string, number>

/** One of those parents, with its counter. */
export type ParentEdge = { parentId: string; counter: number }

/** Negative when `a` comes first; plain string order, the same on every device. */
function compareIds(a: string, b: string): number {
  if (a === b) return 0
  return a < b ? -1 : 1
}

/**
 * A layer's placements, newest first. Moves made at the same time can share a counter; the
 * higher parent id then wins, so every peer picks the same one.
 */
export function rankPlacements(entries: ParentEntries): ParentEdge[] {
  const placements = Array.from(entries, ([parentId, counter]) => ({ parentId, counter }))
  if (placements.length < 2) return placements
  return placements.sort((a, b) => b.counter - a.counter || compareIds(b.parentId, a.parentId))
}

/** The parent a layer would sit under if nothing stopped it; undefined for the root. */
export function newestParent(entries: ParentEntries): string | undefined {
  return rankPlacements(entries).at(0)?.parentId
}

/** Order keys place siblings, and the id those that share one; a missing key sorts first. */
export function compareSiblings(
  [a, keyA = '']: readonly [id: string, orderKey: string | undefined],
  [b, keyB = '']: readonly [id: string, orderKey: string | undefined]
): number {
  return compareIds(keyA, keyB) || compareIds(a, b)
}

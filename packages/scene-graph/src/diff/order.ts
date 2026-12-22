/**
 * Where `id` goes among `others`: just after the nearest of the entries before it in `order`
 * that `others` holds too, or first when it holds none.
 */
export function placeAfterNearest(
  order: readonly string[],
  id: string,
  others: readonly string[]
): number {
  const places = new Map(others.map((other, place) => [other, place]))
  const before = order.slice(0, Math.max(order.indexOf(id), 0))
  const nearest = before.findLast((earlier) => places.has(earlier))
  return nearest === undefined ? 0 : (places.get(nearest) ?? 0) + 1
}

/**
 * For each of `order` that both sides have, the shared entry before it, or null for the first.
 * An entry whose predecessor differs between two orders has moved, whatever was added or
 * removed around it.
 */
export function sharedPredecessors(
  order: readonly string[],
  isShared: (id: string) => boolean
): Map<string, string | null> {
  const predecessors = new Map<string, string | null>()
  let latest: string | null = null
  for (const id of order) {
    if (!isShared(id)) continue
    predecessors.set(id, latest)
    latest = id
  }
  return predecessors
}

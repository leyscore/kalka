import type { SceneGraph } from '@kalka/scene-graph'
import { compareOrderKeys } from '@kalka/scene-graph/order-keys'

interface PlacedLayer {
  id: string
  key: string
}

export interface SavedOrderOptions {
  /** Whether a load just added this layer, or the parent had it before. */
  isNew: (id: string) => boolean
  /** The key of a layer the graph does not have, because it was read packed. */
  keyOfMissing?: (id: string) => string | null
}

/**
 * The children of a parent after a load, which read some of them as `saved`, in their order in
 * the file.
 *
 * A parent that is new has them in that order. One that was there may have been edited, so the
 * children it had stay as they are, and each new one goes next to the one the file has just
 * before it. What the file gives no place goes last.
 */
export function mergeSavedOrder(
  graph: SceneGraph,
  current: readonly string[],
  saved: readonly string[],
  { isNew, keyOfMissing = () => null }: SavedOrderOptions
): string[] {
  const read = new Set(saved)
  const held = new Set(current.filter((id) => !isNew(id)))
  const others = current.filter((id) => !read.has(id) && !held.has(id))
  if (held.size === 0) return [...read, ...others]

  const byKey = (ids: Iterable<string>): PlacedLayer[] =>
    [...ids]
      .flatMap((id) => {
        const node = graph.getNode(id)
        const key = node ? node.source.orderKey : keyOfMissing(id)
        return key === null ? [] : [{ id, key }]
      })
      .sort((a, b) => compareOrderKeys(a.key, b.key))
  const added = [...read].filter((id) => !held.has(id))
  const anchors = byKey(held)
  const placed = anchors.length > 0 ? byKey(added) : []

  // Both lists are in the file's order, so one pass over them finds what each new layer follows.
  const first: string[] = []
  const following = new Map(anchors.map(({ id }) => [id, new Array<string>()]))
  let passed = 0
  for (const { id, key } of placed) {
    while (passed < anchors.length && compareOrderKeys(anchors[passed].key, key) < 0) passed++
    const group = passed > 0 ? following.get(anchors[passed - 1].id) : first
    group?.push(id)
  }

  const isPlaced = new Set(placed.map(({ id }) => id))
  return [
    ...[...held].flatMap((id) => [
      ...(id === anchors.at(0)?.id ? first : []),
      id,
      ...(following.get(id) ?? [])
    ]),
    ...added.filter((id) => !isPlaced.has(id)),
    ...others
  ]
}

import Fuse, { type FuseOptionKey } from 'fuse.js'

/** The items that match `query`, best match first, for lists people pick from. */
export function fuzzySearch<T>(items: readonly T[], keys: FuseOptionKey<T>[], query: string): T[] {
  // Every search of the editor forgives a typo, and finds words anywhere in the text.
  const index = new Fuse(items, { keys, ignoreLocation: true, threshold: 0.2 })
  return index.search(query).map(({ item }) => item)
}

/**
 * The items that match `query` in their own order, for lists people arrange, such as variables
 * grouped and reordered by hand. An empty query keeps every item.
 */
export function fuzzyFilter<T>(items: readonly T[], keys: FuseOptionKey<T>[], query: string): T[] {
  const words = query.trim()
  const matches = new Set(words ? fuzzySearch(items, keys, words) : items)
  return items.filter((item) => matches.has(item))
}

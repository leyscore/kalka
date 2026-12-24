import Fuse, { type FuseOptionKey } from 'fuse.js'

/** Ranked by relevance. Use it where people choose one result, such as a command. */
export function fuzzySearch<T>(items: readonly T[], keys: FuseOptionKey<T>[], query: string): T[] {
  // Every search of the editor forgives a typo, and finds words anywhere in the text.
  const index = new Fuse(items, { keys, ignoreLocation: true, threshold: 0.2 })
  return index.search(query).map(({ item }) => item)
}

/**
 * Filters without ranking. Use it where the order carries meaning, such as a list of variables.
 * With no query, nothing is left out.
 */
export function fuzzyFilter<T>(items: readonly T[], keys: FuseOptionKey<T>[], query: string): T[] {
  const words = query.trim()
  const matches = new Set(words ? fuzzySearch(items, keys, words) : items)
  return items.filter((item) => matches.has(item))
}

/**
 * The keys that order siblings. They are strings compared character by character, as in Figma's
 * `parentIndex.position`, made of the characters from `!` to `~`. A layer can be moved between two
 * others by giving it a key between theirs, and no other layer changes.
 */

const FIRST = '!'.charCodeAt(0)
const LAST = '~'.charCodeAt(0)

/** Orders two keys for a sort. Not `localeCompare`, which puts them in a language's order. */
export function compareOrderKeys(a: string, b: string): number {
  return Number(a > b) - Number(a < b)
}

/** The key of the sibling at `index` in a list numbered from scratch: `!` to `~`, then `~!`… */
export function fractionalPosition(index: number): string {
  const count = LAST - FIRST + 1
  return '~'.repeat(Math.floor(index / count)) + String.fromCharCode(FIRST + (index % count))
}

/**
 * A short key above `lo` and below `hi`, where null leaves that side open. Null when there is
 * none: the bounds are out of order, or `hi` is `lo` and a `!`.
 */
function keyBetween(lo: string | null, hi: string | null): string | null {
  const floor = lo ?? ''
  if (hi !== null && floor >= hi) return null
  // Copies the bounds until a character fits between theirs. Once the key holds a character lower
  // than the one `hi` has there, `hi` no longer limits it.
  let ceiling = hi
  let key = ''
  for (let at = 0; at !== ceiling?.length; at++) {
    const isAboveFloor = at >= floor.length
    const low = isAboveFloor ? FIRST - 1 : floor.charCodeAt(at)
    const high = ceiling?.charCodeAt(at) ?? LAST + 1
    if (high - low > 1) return key + String.fromCharCode((low + high) >> 1)
    key += String.fromCharCode(isAboveFloor ? high : low)
    if (!isAboveFloor && low !== high) ceiling = null
  }
  // `hi` is `lo` and only `!`s: one fewer of them is all that sorts between.
  const shorter = key.slice(0, -1)
  return shorter > floor ? shorter : null
}

/** A key between the bounds that ends with `suffix`, or null if none was found. */
function suffixedKeyBetween(lo: string | null, hi: string | null, suffix: string): string | null {
  const key = keyBetween(lo, hi)
  if (key === null) return null
  if (hi === null || key + suffix < hi) return key + suffix
  // Anything can follow a key without going past `hi`, unless `hi` starts with it.
  return hi.startsWith(key) ? suffixedKeyBetween(key, hi, suffix) : null
}

/**
 * A key for a layer that goes after `lo` and before `hi`, each null at an end of the list.
 *
 * People who insert at the same place at the same time would make the same key. A `suffix` of a
 * few random characters tells theirs apart, and is left out where it doesn't fit.
 *
 * There is always an answer. When no key sorts between the two (see `hasOrderKeyBetween`), it is
 * one above `lo` alone, and `hi` needs a new key.
 */
export function orderKeyBetween(lo: string | null, hi: string | null, suffix = ''): string {
  const key = suffixedKeyBetween(lo, hi, suffix) ?? keyBetween(lo, hi)
  return key ?? (keyBetween(lo, null) ?? '') + suffix
}

/** Whether a layer can go between these two without a new key for `hi`. */
export function hasOrderKeyBetween(lo: string | null, hi: string | null): boolean {
  return keyBetween(lo, hi) !== null
}

/** A sibling whose key can stay, linked to the one that stays before it. */
interface KeptSibling {
  index: number
  key: string
  before: KeptSibling | undefined
}

/** The most siblings whose keys are already in order, so that a moved layer alone gets a new one. */
function siblingsInOrder(sourceKeys: ReadonlyArray<string | null | undefined>): KeptSibling[] {
  // For each length, the run of that length that ends on the lowest key, and so is easiest to
  // extend. The search starts from the longest, which is right away the one in an ordered list.
  const runs: KeptSibling[] = []
  sourceKeys.forEach((key, index) => {
    if (!key) return
    const longest = runs.findLastIndex((run) => run.key < key)
    // The siblings before the first one that stays need keys below its own.
    if (longest === -1 && index > 0 && !hasOrderKeyBetween(null, key)) return
    runs[longest + 1] = { index, key, before: runs[longest] }
  })
  const kept: KeptSibling[] = []
  for (let sibling = runs.at(-1); sibling; sibling = sibling.before) kept.push(sibling)
  return kept.reverse()
}

export interface SiblingOrderKeyOptions {
  /**
   * Makes the suffix of a new key, for `orderKeyBetween`. Without it, a sibling gets the key of
   * its index wherever that key is in order.
   */
  suffix?: () => string
}

/** Keys for the siblings `from` to `to` (excluded) that lie between two keys, or null. */
function keysInGap(
  [from, to]: readonly [number, number],
  lo: string | null,
  hi: string | null,
  { suffix }: SiblingOrderKeyOptions
): string[] | null {
  const fits = (key: string, after: string | null) =>
    (after === null || key > after) && (hi === null || key < hi)
  const keys: string[] = []
  let last = lo
  for (let index = from; index < to; index++) {
    let key: string | null = suffix
      ? orderKeyBetween(last, hi, suffix())
      : fractionalPosition(index)
    if (!fits(key, last)) key = suffix ? null : keyBetween(last, hi)
    if (key === null) return null
    keys.push(key)
    last = key
  }
  return keys
}

/**
 * Keys for all the siblings, in the order they are listed. As many as possible keep the key they
 * have, and the others get one that fits, so that no two are the same.
 */
export function siblingOrderKeys(
  sourceKeys: ReadonlyArray<string | null | undefined>,
  options: SiblingOrderKeyOptions = {}
): string[] {
  const keys: string[] = []
  const fillTo = (index: number, hi: string | null): boolean => {
    const missing = keysInGap([keys.length, index], keys.at(-1) ?? null, hi, options)
    for (const key of missing ?? []) keys.push(key)
    return missing !== null
  }
  // A key that leaves no room for the siblings before it is given up, and replaced with them.
  for (const { index, key } of siblingsInOrder(sourceKeys)) {
    if (fillTo(index, key)) keys.push(key)
  }
  fillTo(sourceKeys.length, null)
  return keys
}

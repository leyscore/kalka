/** What holds words in code: quotes, tags and brackets. */
const EDGE = /[\s"'`<>{}()=,;]/

/** The words of a written line that went and those that came, without what stayed around them. */
export function changedWords(before: string, after: string): { old: string; fresh: string } {
  const shortest = Math.min(before.length, after.length)
  let start = 0
  while (start < shortest && before[start] === after[start]) start++
  let end = 0
  while (end < shortest - start && before.at(-1 - end) === after.at(-1 - end)) end++
  // Whole words: `h-10` became `h-12`, not a `0` a `2`.
  while (start > 0 && !EDGE.test(before[start - 1])) start--
  while (end > 0 && !EDGE.test(before[before.length - end])) end--
  return {
    old: before.slice(start, before.length - end).trim(),
    fresh: after.slice(start, after.length - end).trim()
  }
}

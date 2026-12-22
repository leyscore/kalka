import { replacedCharacters, type StyledText } from '#core/text/style-runs'

import { findRanges, type FindOptions } from './search'

export type ReplaceMatchOptions = Pick<FindOptions, 'query' | 'matchCase' | 'wholeWord'>

/**
 * A text layer's characters and runs with each range replaced, or null when none of them still
 * holds the query: the document may have changed since the search. Each replacement takes the
 * style of the first character it replaces, so bold or coloured words keep their look.
 */
export function replacedText(
  node: StyledText,
  ranges: ReadonlyArray<readonly [number, number]>,
  replacement: string,
  options: ReplaceMatchOptions
): (StyledText & { count: number }) | null {
  const current = new Set(findRanges(node.text, options).map(([start, end]) => `${start}:${end}`))
  const valid = ranges
    .filter(([start, end]) => current.has(`${start}:${end}`))
    .toSorted((a, b) => b[0] - a[0])
  if (valid.length === 0) return null
  let replaced: StyledText = node
  // From the end, so the ranges still to replace keep their offsets.
  for (const [start, end] of valid) {
    replaced = replacedCharacters(replaced, replacement, { start, end })
  }
  return { ...replaced, count: valid.length }
}

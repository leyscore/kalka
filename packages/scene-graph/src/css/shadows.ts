import valueParser, { type Node } from 'postcss-value-parser'

import { tryParseColor } from '../color'
import { BLACK } from '../constants'
import type { Color } from '../primitives'
import type { Effect } from '../types'
import { parseCSSNumber, splitAtCommas } from './values'

/**
 * One shadow, whose lengths, color and `inset` come in any order, or null for anything else, like
 * `none`. Without a color it takes that of the text, which is taken to be black.
 */
function readShadow(nodes: readonly Node[]): Effect | null {
  const lengths: number[] = []
  const colors: Color[] = []
  let type: Effect['type'] = 'DROP_SHADOW'
  for (const node of nodes) {
    const text = valueParser.stringify(node)
    const length = node.type === 'word' ? parseCSSNumber(text) : null
    const color = length === null ? tryParseColor(text) : null
    if (length !== null) lengths.push(length)
    else if (color) colors.push(color)
    else if (text.toLowerCase() === 'inset') type = 'INNER_SHADOW'
    else return null
  }
  if (lengths.length < 2 || lengths.length > 4 || colors.length > 1) return null
  const [color = { ...BLACK }] = colors
  if (color.a === 0) return null
  const [x, y, radius = 0, spread = 0] = lengths
  return { type, color, offset: { x, y }, radius, spread, visible: true }
}

/** The shadows that a `box-shadow` or a `text-shadow` draws, in the order it lists them. */
export function parseCSSShadows(value = ''): Effect[] {
  return splitAtCommas(valueParser(value).nodes)
    .map(readShadow)
    .filter((shadow) => shadow !== null)
}

import valueParser, { type Node } from 'postcss-value-parser'

import { tryParseColor } from '../color'
import type { Color } from '../primitives'

/** What each unit whose size never changes is worth. A `rem` is a browser's default font size. */
const PIXELS_PER_UNIT: ReadonlyMap<string, number> = new Map([
  ['', 1],
  ['px', 1],
  ['rem', 16]
])

/**
 * The pixels a CSS length stands for wherever it is written, a plain number being pixels too. Null
 * for words like `auto`, and for units such as `%`, `em` and `vh` that need a layer to mean one.
 */
export function parseCSSNumber(value = ''): number | null {
  const { number = '', unit = '' } = valueParser.unit(value.trim()) || {}
  const pixels = Number(number) * (PIXELS_PER_UNIT.get(unit.toLowerCase()) ?? Number.NaN)
  return number !== '' && Number.isFinite(pixels) ? pixels : null
}

/** The color a value paints, or null when it is no color or leaves nothing to see. */
export function parseCSSColor(value = ''): Color | null {
  const color = tryParseColor(value.trim())
  return color && color.a > 0 ? color : null
}

const isMeaningful = ({ type }: Node) => type !== 'space' && type !== 'comment'

/** The words and functions of a value, each written whole, such as `rgb(0, 0, 0)`. */
export function splitCSSValue(value: string): string[] {
  const { nodes } = valueParser(value)
  return nodes.filter(isMeaningful).map((node) => valueParser.stringify(node))
}

/** The items of a comma list or the arguments of a function, without spaces and comments. */
export function splitAtCommas(nodes: readonly Node[]): Node[][] {
  const items: Node[][] = [[]]
  for (const node of nodes) {
    if (node.type === 'div' && node.value === ',') items.push([])
    else if (isMeaningful(node)) items.at(-1)?.push(node)
  }
  return items
}

import { tryParseColor } from '@kalka/scene-graph/color'
import { parseCSSNumber, splitCSSValue } from '@kalka/scene-graph/css'

import { perSide } from '../sides'
import type { DesignStyleDeclaration } from '../types'

/** `transparent` is a color here: a shorthand may well be setting it on purpose. */
const isColor = (part: string) => tryParseColor(part) !== null

/** What a shorthand sets, by the part of it that says so. */
const EXPANSIONS: Record<string, (parts: string[]) => Record<string, string | undefined>> = {
  margin: (parts) => sides('margin', parts),
  padding: (parts) => sides('padding', parts),
  gap: ([row, column = row]) => ({ 'row-gap': row, 'column-gap': column }),
  border: (parts) => ({
    'border-color': parts.find(isColor),
    'border-width': parts.find((part) => parseCSSNumber(part) !== null)
  }),
  background: (parts) => ({ 'background-color': parts.find(isColor) }),
  font: fontParts
}

/** How a font's size starts: a length or a function, where its weight is a bare number. */
const FONT_SIZE = /^(?:[\d.]+(?:[a-z]+|%)$|(?:calc|clamp|min|max)\()/i

/**
 * What `font` sets: its style and weight before the size, the line height after a slash, then the
 * families. What it leaves out goes back to normal. Without a size, as in `inherit`, it says none.
 */
function fontParts(parts: string[]): Record<string, string | undefined> {
  const at = parts.findIndex((part) => FONT_SIZE.test(part))
  if (at === -1) return {}
  const before = parts.slice(0, at)
  const after = parts.slice(at + 1).map((part) => part.trim())
  const line = after[0] === '/' ? after.splice(0, 2)[1] : undefined
  return {
    'font-style': before.find((part) => /^(?:italic|oblique)$/i.test(part)) ?? 'normal',
    'font-weight': before.find((part) => /^(?:\d+|bold)$/i.test(part)) ?? 'normal',
    'font-size': parts[at],
    'line-height': line ?? 'normal',
    'font-family': after.join(' ').replaceAll(' ,', ',')
  }
}

/** The weights that have a name, as the numbers layers hold. */
const WEIGHTS: Record<string, string | undefined> = { normal: '400', bold: '700' }

function sides(
  property: string,
  [top, right = top, bottom = top, left = right]: string[]
): Record<string, string> {
  const values = [top, right, bottom, left]
  return Object.fromEntries(perSide(property).map((longhand, at) => [longhand, values[at]]))
}

/** Adds the longhands that shorthands in `style` stand for, where it does not state its own. */
export function expandShorthands(style: DesignStyleDeclaration): DesignStyleDeclaration {
  const expanded = { ...style }
  for (const [shorthand, expand] of Object.entries(EXPANSIONS)) {
    const written = expanded[shorthand]
    if (!written) continue
    for (const [longhand, value] of Object.entries(expand(splitCSSValue(written))))
      if (value) expanded[longhand] ??= value
  }
  const weight = WEIGHTS[expanded['font-weight']?.toLowerCase() ?? '']
  if (weight) expanded['font-weight'] = weight
  return expanded
}

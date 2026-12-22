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
  background: (parts) => ({ 'background-color': parts.find(isColor) })
}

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
  return expanded
}

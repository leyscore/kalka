import type { Fill, Variable } from '@kalka/scene-graph'
import { colorToHexRaw } from '@kalka/scene-graph/color'

const GRADIENT = /^GRADIENT_?/

/** What a fill's row reads: its variable, its color, or the kind of paint it is. */
export function fillLabel(fill: Fill, boundVariable?: Variable): string {
  const own = fill.type === 'SOLID' ? colorToHexRaw(fill.color) : fill.type.replace(GRADIENT, '')
  return boundVariable?.name ?? own
}

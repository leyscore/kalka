import { parseColor } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'

/** A color as scripts give it: any CSS color, or its channels from 0 to 1. */
export type ColorInput = string | Color

export const readColor = (input: ColorInput): Color =>
  typeof input === 'string' ? parseColor(input) : input

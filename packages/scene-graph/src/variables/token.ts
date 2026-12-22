import type { TokenUnit } from '../types'

/** The pixels in a `rem`, at the size that browsers give the root of a page by default. */
export const ROOT_FONT_SIZE_PX = 16

const PIXELS_PER_UNIT: Partial<Record<TokenUnit, number>> = { rem: ROOT_FONT_SIZE_PX }

/** A number typed in a unit as tokens store it, in pixels for a length. */
export function tokenNumberFromUnit(typed: number, unit: TokenUnit): number {
  return typed * (PIXELS_PER_UNIT[unit] ?? 1)
}

/** A stored number as it is shown in a unit. */
export function tokenNumberInUnit(stored: number, unit: TokenUnit): number {
  return stored / (PIXELS_PER_UNIT[unit] ?? 1)
}

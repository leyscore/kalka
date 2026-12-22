import { wcagContrast } from 'culori'

import { BLACK, WHITE } from '../constants'
import type { Color } from '../primitives'

type OpaqueColor = Omit<Color, 'a'>

const CHANNELS = ['r', 'g', 'b'] as const

/** What the eye sees of a color laid on an opaque one: an opaque color again. */
export function compositeOver(foreground: Color, background: Color, alpha = foreground.a): Color {
  const seen: Color = { ...BLACK }
  for (const channel of CHANNELS) {
    seen[channel] = foreground[channel] * alpha + background[channel] * (1 - alpha)
  }
  return seen
}

/** How well two opaque colors tell apart after WCAG 2, from 1 for the same one up to 21. */
export function contrastRatio(first: OpaqueColor, second: OpaqueColor): number {
  return wcagContrast({ mode: 'rgb', ...opaque(first) }, { mode: 'rgb', ...opaque(second) })
}

function opaque({ r, g, b }: OpaqueColor): OpaqueColor {
  return { r, g, b }
}

/** The color to write with on an opaque background: black, or white when that reads better. */
export function readableForeground(background: OpaqueColor): Color {
  const [onBlack, onWhite] = [BLACK, WHITE].map((ink) => contrastRatio(background, ink))
  return onBlack >= onWhite ? BLACK : WHITE
}

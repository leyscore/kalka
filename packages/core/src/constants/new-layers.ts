import type { Fill, Stroke } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

import { CANVAS_BG_COLOR } from './canvas'

/** The light or dark interface a new page or section takes its colors from, as in Figma. */
export type InterfaceTheme = 'light' | 'dark'

/** An opaque grey, from 0 for black to 255 for white. */
function grey(level: number): Color {
  const channel = level / 255
  return { r: channel, g: channel, b: channel, a: 1 }
}

function solid(color: Color): Fill {
  return { type: 'SOLID', color, opacity: 1, visible: true }
}

const WHITE_FILL = solid(grey(255))

export const DEFAULT_FRAME_FILL = WHITE_FILL
/** Figma's #D9D9D9 for new shapes. */
export const DEFAULT_SHAPE_FILL = solid(grey(217))

/** A new page's background, which Figma picks from the interface theme it was made in. */
export const PAGE_DEFAULT_BACKGROUNDS: Record<InterfaceTheme, Color> = {
  light: CANVAS_BG_COLOR,
  dark: grey(0x1e)
}

/** A new section's fill, which Figma picks from the interface theme it was made in. */
export const SECTION_DEFAULT_FILLS: Record<InterfaceTheme, Fill> = {
  light: WHITE_FILL,
  dark: solid(grey(0x44))
}
export const SECTION_DEFAULT_STROKE: Stroke = {
  ...solid(grey(255)),
  opacity: 0.1,
  weight: 1,
  align: 'INSIDE'
}
export const SECTION_CORNER_RADIUS = 2

import type { Fill, Stroke } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

import { CANVAS_BG_COLOR } from './canvas'

/** The interface themes that change the colors of new pages and sections. */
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
export const DEFAULT_SHAPE_FILL = solid(grey(217))

/** The background of a page made in each theme. Later theme changes leave it alone. */
export const PAGE_DEFAULT_BACKGROUNDS: Record<InterfaceTheme, Color> = {
  light: CANVAS_BG_COLOR,
  dark: grey(0x1e)
}

/** What fills a section made in each theme. */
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

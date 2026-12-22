import type { Color } from '@kalka/scene-graph/primitives'

/** What several layers of the overlay draw alike. Colors are sampled from Figma desktop 126. */

/** Components, their instances and sets. */
export const COMPONENT_PURPLE: Color = { r: 0.592, g: 0.278, b: 1, a: 1 }
/** Slots, the pink of the app's `--color-slot`. */
export const SLOT_PINK: Color = { r: 0.949, g: 0.294, b: 0.737, a: 1 }
/** Distances between layers, and to guides. */
export const DISTANCE_RED: Color = { r: 0.949, g: 0.282, b: 0.133, a: 1 }

/** Strength of what surrounds the thing being worked on: a parent's outline, a handle's arm. */
export const CONTEXT_ALPHA = 0.5

/** Width of the rulers along the top and left of the canvas, in screen pixels. */
export const RULER_THICKNESS = 20

/** The pill that tells a size or a radius. The type size also serves other small numbers. */
export const READOUT = { fontSize: 10, height: 18, radius: 4, padding: 6, baseline: 13 }

/** How a kind of auto layout spacing shows: its handle's line, its area and its value's pill. */
export type SpacingLook = Record<'line' | 'tint' | 'pill', Color>

const BLUE = { r: 0.294, g: 0.455, b: 0.941 }
const MAGENTA = { r: 1, g: 0.32, b: 0.68 }

export const PADDING_LOOK: SpacingLook = {
  line: { ...BLUE, a: 0.82 },
  tint: { ...BLUE, a: 0.1 },
  pill: { r: 0.271, g: 0.592, b: 0.973, a: 1 }
}

export const GAP_LOOK: SpacingLook = {
  line: { ...MAGENTA, a: 0.78 },
  tint: { ...MAGENTA, a: 0.1 },
  pill: { r: 0.886, g: 0.271, b: 0.686, a: 1 }
}

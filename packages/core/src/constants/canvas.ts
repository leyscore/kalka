import type { Color } from '@kalka/scene-graph/primitives'

export const DEFAULT_SHADOW_COLOR: Color = { r: 0, g: 0, b: 0, a: 0.25 }
/** Kalka blue, #2F5BEA. */
export const SELECTION_COLOR = { r: 0.184, g: 0.357, b: 0.918, a: 1 } satisfies Color
export const CANVAS_BG_COLOR = { r: 0.96, g: 0.96, b: 0.96, a: 1 } satisfies Color

export const DEFAULT_FONT_SIZE = 14
export const LABEL_FONT_SIZE = 11

export const LABEL_OFFSET_Y = 8

/** A section's title, a tag over its corner. */
export const SECTION_TITLE = {
  /**
   * The bundled Inter SemiBold under a name of its own, on the canvas and in the page, so renaming
   * a title shows the same glyphs and document fonts named Inter cannot replace them.
   */
  font: { family: 'Kalka Section Title', url: '/Inter-SemiBold.ttf', size: 11 },
  gap: 6,
  height: 24,
  paddingX: 6
} as const

/** A component's name, after its diamond. */
export const COMPONENT_LABEL = { fontSize: 11, gap: 6, icon: { size: 10, gap: 4 } } as const

export const FLASH_ATTACK_MS = 200
export const FLASH_HOLD_MS = 400
export const FLASH_RELEASE_MS = 300

/** The badge of a layer with design issues. */
export const ISSUE_MARKER = {
  height: 16,
  paddingX: 5,
  ring: 1.5,
  /** The most it counts to. */
  maxCount: 99,
  /** From the layer's corner; clears the 8px selection handle. */
  offset: 4,
  /** From the edge of the view. */
  inset: 4,
  /** Those closer to each other than this merge into one. */
  mergeWithin: 2,
  /** A layer smaller than this on screen passes its badge to an ancestor. */
  minTarget: 24
} as const

/** The badge of issues out of view, on the edge of it. */
export const ISSUE_EDGE_PIN = {
  /** The chevron it points with, beyond its ring. */
  arrow: 5,
  mergeWithin: 24
} as const

export const AI_DONE_DURATION_MS = 800

/** How far outside a shape, in screen pixels, a click still selects it (Figma desktop 126). */
export const LAYER_HIT_PAD = 3.5
export const ROTATION_HANDLE_DISTANCE = 24

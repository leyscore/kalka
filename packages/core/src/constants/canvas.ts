import type { Color } from '@kalka/scene-graph/primitives'

export const DEFAULT_SHADOW_COLOR: Color = { r: 0, g: 0, b: 0, a: 0.25 }
/** Kalka blue, #2F5BEA. */
export const SELECTION_COLOR = { r: 0.184, g: 0.357, b: 0.918, a: 1 } satisfies Color
export const CANVAS_BG_COLOR = { r: 0.96, g: 0.96, b: 0.96, a: 1 } satisfies Color

export const DEFAULT_FONT_SIZE = 14
export const LABEL_FONT_SIZE = 11

export const LABEL_OFFSET_Y = 8

export const SECTION_TITLE_HEIGHT = 24
export const SECTION_TITLE_PADDING_X = 6
export const SECTION_TITLE_FONT_SIZE = 11
/**
 * The family section titles draw in: the bundled Inter SemiBold under a name of its own, on the
 * canvas and in the page, so renaming a title shows the same glyphs and document fonts named
 * Inter cannot replace them.
 */
export const SECTION_TITLE_FONT_FAMILY = 'Kalka Section Title'
export const SECTION_TITLE_FONT_URL = '/Inter-SemiBold.ttf'
export const SECTION_TITLE_GAP = 6

export const COMPONENT_LABEL_FONT_SIZE = 11
export const COMPONENT_LABEL_GAP = 6
export const COMPONENT_LABEL_ICON_SIZE = 10
export const COMPONENT_LABEL_ICON_GAP = 4

export const FLASH_ATTACK_MS = 200
export const FLASH_HOLD_MS = 400
export const FLASH_RELEASE_MS = 300

export const ISSUE_MARKER_HEIGHT = 16
export const ISSUE_MARKER_PADDING_X = 5
/** Gap between a layer's corner and its marker; clears the 8px selection handle. */
export const ISSUE_MARKER_OFFSET = 4
/** Markers closer than this merge into one. */
export const ISSUE_MARKER_GAP = 2
export const ISSUE_MARKER_VIEWPORT_INSET = 4
/** Layers smaller than this on screen pass their marker to an ancestor. */
export const ISSUE_MARKER_MIN_TARGET = 24
export const ISSUE_MARKER_MAX_COUNT = 99
/** Edge pins closer than this along the viewport edge merge into one. */
export const ISSUE_EDGE_MERGE_GAP = 24
/** Length of the chevron an edge pin points with, beyond its ring. */
export const ISSUE_EDGE_ARROW = 5
export const ISSUE_MARKER_RING_WIDTH = 1.5

export const AI_DONE_DURATION_MS = 800

/** How far outside a shape, in screen pixels, a click still selects it (Figma desktop 126). */
export const LAYER_HIT_PAD = 3.5
export const ROTATION_HANDLE_DISTANCE = 24

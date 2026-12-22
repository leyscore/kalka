import type { SceneNode } from '../types'

/**
 * Fields that go together wherever they are used. The lists of what a text style holds, a class
 * can set or an instance follows are made of these.
 */

const SIDES = ['Top', 'Right', 'Bottom', 'Left'] as const

export const PADDINGS = SIDES.map((side) => `padding${side}` as const)
export const BORDER_WEIGHTS = SIDES.map((side) => `border${side}Weight` as const)
/** Clockwise from the top left, as CSS lists them. */
export const CORNER_RADII = (['topLeft', 'topRight', 'bottomRight', 'bottomLeft'] as const).map(
  (corner) => `${corner}Radius` as const
)
export const GAPS = [
  'itemSpacing',
  'counterAxisSpacing'
] as const satisfies readonly (keyof SceneNode)[]
export const GRID_GAPS = ['gridColumnGap', 'gridRowGap'] as const

/** The fields that link a layer to its shared styles. */
export const STYLE_LINK_FIELDS = (['fill', 'stroke', 'text', 'effect', 'grid'] as const).map(
  (kind) => `${kind}StyleId` as const
)

/** The font a text is set in. */
export const FONT_FIELDS = ['fontFamily', 'fontWeight', 'italic', 'fontSize'] as const
/** What the font is asked for beyond its letters. */
export const FONT_TUNING = ['fontFeatures', 'fontVariations'] as const
export const PARAGRAPH_SPACES = ['paragraphSpacing', 'paragraphIndent', 'listSpacing'] as const
export const TEXT_ALIGNMENTS = ['textAlignHorizontal', 'textAlignVertical'] as const

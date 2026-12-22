import type { SceneNode } from '../types'
import { FONT_FIELDS, FONT_TUNING, PARAGRAPH_SPACES, TEXT_ALIGNMENTS } from './families'
import { SIZE_FIELDS } from './geometry'

type Fields = readonly (keyof SceneNode)[]

/** The fields that a text's width on one line depends on. */
export const TEXT_METRIC_FIELDS = [
  'text',
  'styleRuns',
  'listLines',
  ...FONT_FIELDS,
  ...FONT_TUNING,
  'letterSpacing',
  ...PARAGRAPH_SPACES
] as const satisfies Fields

/** The fields that change which letters are drawn, or where in the text's box. */
export const TEXT_SHAPING_FIELDS = [
  ...TEXT_METRIC_FIELDS,
  ...TEXT_ALIGNMENTS,
  'lineHeight',
  'textDirection',
  'textCase'
] as const satisfies Fields

/** The box a text is laid out in, and how the text sizes it. */
export const TEXT_LAYOUT_FIELDS = [
  ...SIZE_FIELDS,
  'maxLines',
  'textAutoResize'
] as const satisfies Fields

/** The line under or through a text. */
export const TEXT_DECORATION_FIELDS = [
  'textDecoration',
  'textUnderlineOffset',
  ...(['Style', 'Thickness', 'Fills', 'SkipInk'] as const).map(
    (part) => `textDecoration${part}` as const
  )
] as const satisfies Fields

/** Line height and letter spacing, each with the unit it was set in. */
export const SPACING_FIELDS = (['lineHeight', 'letterSpacing'] as const).flatMap(
  (spacing) => [spacing, `${spacing}Unit`] as const
)

/** How text is styled, apart from its content and how its box sizes. */
export const TEXT_STYLE_FIELDS = [
  ...FONT_FIELDS,
  ...FONT_TUNING,
  ...SPACING_FIELDS,
  ...PARAGRAPH_SPACES,
  ...TEXT_ALIGNMENTS,
  ...TEXT_DECORATION_FIELDS,
  'textCase'
] as const satisfies Fields

/**
 * What a shared text style holds and gives the layers that use it, as Figma's text styles do.
 * Alignment and how the box sizes stay with each layer.
 */
export const SHARED_TEXT_STYLE_FIELDS = [
  ...FONT_FIELDS,
  ...SPACING_FIELDS,
  ...PARAGRAPH_SPACES,
  'textDecoration',
  'textCase',
  'fontFeatures'
] as const satisfies Fields

import type { BlendMode } from '@kalka/scene-graph'

/** The ways a paint blends with what is under it, in the order and families of Figma's menu. */
const FAMILIES = {
  plain: ['NORMAL'],
  darker: ['DARKEN', 'MULTIPLY', 'COLOR_BURN'],
  lighter: ['LIGHTEN', 'SCREEN', 'COLOR_DODGE'],
  contrast: ['OVERLAY', 'SOFT_LIGHT', 'HARD_LIGHT'],
  inversion: ['DIFFERENCE', 'EXCLUSION'],
  component: ['HUE', 'SATURATION', 'COLOR', 'LUMINOSITY']
} as const satisfies Record<string, readonly BlendMode[]>

export const PAINT_BLEND_MODES = Object.values(FAMILIES).flat()

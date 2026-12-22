import type { SceneNode } from '../types'
import { GAPS, GRID_GAPS, PADDINGS } from './families'

const AXES = ['primaryAxis', 'counterAxis'] as const

/** How a frame lays out its children: auto layout and its grid tracks. */
export const AUTO_LAYOUT_FIELDS = [
  'layoutMode',
  'layoutWrap',
  'layoutDirection',
  ...AXES.map((axis) => `${axis}Sizing` as const),
  ...AXES.map((axis) => `${axis}Align` as const),
  'counterAxisAlignContent',
  ...GAPS,
  ...PADDINGS,
  'gridTemplateColumns',
  'gridTemplateRows',
  ...GRID_GAPS,
  'strokesIncludedInLayout'
] as const satisfies readonly (keyof SceneNode)[]

/** What `set_layout`, `set_layout_child` and `batch_update` call the auto-layout properties. */
export const LAYOUT_PROPERTIES = {
  spacing: 'itemSpacing',
  align: 'primaryAxisAlignItems',
  counter_align: 'counterAxisAlignItems',
  // One side's padding is more specific than all of them, so it is written after.
  padding: ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'],
  padding_horizontal: ['paddingLeft', 'paddingRight'],
  padding_vertical: ['paddingTop', 'paddingBottom']
} as const

export const LAYOUT_CHILD_PROPERTIES = {
  sizing_horizontal: 'layoutSizingHorizontal',
  sizing_vertical: 'layoutSizingVertical',
  grow: 'layoutGrow'
} as const

export const DIRECTIONS = ['HORIZONTAL', 'VERTICAL'] as const
export const MAIN_AXIS_ALIGNMENTS = ['MIN', 'CENTER', 'MAX', 'SPACE_BETWEEN'] as const
export const CROSS_AXIS_ALIGNMENTS = ['MIN', 'CENTER', 'MAX', 'STRETCH'] as const
export const SIZINGS = ['FIXED', 'HUG', 'FILL'] as const
/** Which way text runs and children flow; `AUTO` follows the content or the parent. */
export const WRITING_DIRECTIONS = ['AUTO', 'LTR', 'RTL'] as const
export const TEXT_RESIZE_MODES = ['NONE', 'WIDTH_AND_HEIGHT', 'HEIGHT', 'TRUNCATE'] as const

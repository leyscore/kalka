import type { Color } from '../primitives'

export type LayoutMode = 'NONE' | 'HORIZONTAL' | 'VERTICAL' | 'GRID'
/** The way a row runs; `AUTO` is the way of the language around it. */
export type LayoutDirection = 'AUTO' | 'LTR' | 'RTL'
export type LayoutWrap = 'NO_WRAP' | 'WRAP'
/**
 * How `LayerSizing` describes an axis. No layer stores `FILL`: it follows from how the layer grows
 * and stretches in its parent.
 */
export type LayoutSizing = AxisSizingMode | 'FILL'
/** What a frame with auto layout does on an axis: stay as it is, or fit what is in it. */
export type AxisSizingMode = 'FIXED' | 'HUG'

/** Where something can sit along an axis. */
type Place = 'MIN' | 'CENTER' | 'MAX'
export type LayoutAlign = Place | 'SPACE_BETWEEN'
export type LayoutCounterAlign = Place | 'STRETCH' | 'BASELINE'
export type LayoutAlignSelf = LayoutCounterAlign | 'AUTO'
/** Where a grid child sits across its cell, as Figma's `gridChildHorizontalAlign`. */
export type GridChildAlign = Place | 'AUTO'
export type ConstraintType = Place | 'STRETCH' | 'SCALE'

export type GridTrackSizing = 'FIXED' | 'FR' | 'AUTO'

export interface GridTrack {
  sizing: GridTrackSizing
  value: number
}

/** The cell a grid child starts in and how many it takes each way. */
export type GridPosition = Record<'column' | 'row' | `${'column' | 'row'}Span`, number>

/** Columns, rows or a grid drawn over a frame to align layers to. */
export interface LayoutGrid {
  /** `STRIPES` is the archive's name for columns or rows, along `axis`. */
  pattern?: 'COLUMNS' | 'ROWS' | 'GRID' | 'STRIPES'
  axis?: 'X' | 'Y'
  visible?: boolean
  color?: Color
  /** Figma's plugin API says `alignment` for what an archive calls `type`. */
  type?: Place | 'STRETCH'
  alignment?: Place | 'STRETCH'
  /** Figma's plugin API reports an Auto count as `null` and accepts `Infinity` for it. */
  count?: number | null
  /** The count, in an archive. */
  numSections?: number
  sectionSize?: number
  gutterSize?: number
  offset?: number
}

type Side = 'Top' | 'Right' | 'Bottom' | 'Left'
type Extent = 'Width' | 'Height'

/**
 * What each side of a layer, or each of its axes, has of its own. They are mapped types since Vue,
 * which reads the props of a component from them, does not know `Record`.
 */
type SideFields = { [Field in `padding${Side}` | `border${Side}Weight`]: number } & {
  [Field in `${'min' | 'max'}${Extent}`]: number | null
} & { [Field in `${'horizontal' | 'vertical'}Constraint`]: ConstraintType } & {
  [Field in `${'primary' | 'counter'}AxisSizing`]: AxisSizingMode
}

export interface LayoutFields extends SideFields {
  layoutMode: LayoutMode
  layoutDirection: LayoutDirection
  layoutWrap: LayoutWrap
  primaryAxisAlign: LayoutAlign
  counterAxisAlign: LayoutCounterAlign
  /** How wrapped rows share the room left over. */
  counterAxisAlignContent: 'AUTO' | 'SPACE_BETWEEN'
  itemSpacing: number
  counterAxisSpacing: number
  /** The first child is drawn over the ones after it. */
  itemReverseZIndex: boolean
  strokesIncludedInLayout: boolean
  gridTemplateColumns: GridTrack[]
  gridTemplateRows: GridTrack[]
  gridColumnGap: number
  gridRowGap: number

  /** In an auto-layout parent, `ABSOLUTE` takes the layer out of the flow. */
  layoutPositioning: 'AUTO' | 'ABSOLUTE'
  layoutGrow: number
  layoutAlignSelf: LayoutAlignSelf
  gridPosition: GridPosition | null
  /**
   * A grid child's horizontal place in its cell; its vertical place is `layoutAlignSelf`, as
   * `align-self` is in CSS grid.
   */
  gridChildHorizontalAlign: GridChildAlign
}

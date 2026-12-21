import type { LayoutGrid } from '@kalka/scene-graph'
import { AUTO_LAYOUT_GRID_COUNT, layoutGridCount } from '@kalka/scene-graph/layout-guides'

/** Figma's count for a new set of columns or rows. */
export const DEFAULT_GRID_COUNT = 5

export type GuidePattern = 'GRID' | 'COLUMNS' | 'ROWS'
export type GuideAlignment = NonNullable<LayoutGrid['alignment']>
/** The fields of a guide edited as numbers, which a drag scrubs. */
export type GuideNumber = 'count' | 'gutterSize' | 'sectionSize' | 'offset'

/** Figma's size for a new grid's squares, in px. */
const DEFAULT_SQUARE = 10

/** What a guide looks like, whichever of Figma's plugin or file shapes it is stored in. */
export interface GuideView {
  pattern: GuidePattern
  alignment: GuideAlignment
  count: number
  /** As many sections as the frame holds, instead of a number of them. */
  autoCount: boolean
  /** The size of a section, or of a grid's squares, in px. */
  size: number
  offset: number
  gutter: number
  color: NonNullable<LayoutGrid['color']>
  hidden: boolean
}

function guidePattern({ axis, pattern }: LayoutGrid): GuidePattern {
  switch (pattern) {
    case 'GRID':
    case 'COLUMNS':
    case 'ROWS':
      return pattern
    default:
      // A file names stripes along an axis instead.
      return axis === 'Y' ? 'ROWS' : 'COLUMNS'
  }
}

export function guideView(grid: LayoutGrid): GuideView {
  const pattern = guidePattern(grid)
  const count = layoutGridCount(grid)
  return {
    pattern,
    alignment: grid.alignment ?? grid.type ?? 'STRETCH',
    count,
    autoCount: count === AUTO_LAYOUT_GRID_COUNT,
    size: grid.sectionSize ?? (pattern === 'GRID' ? DEFAULT_SQUARE : 0),
    offset: grid.offset ?? 0,
    gutter: grid.gutterSize ?? 0,
    color: grid.color ?? { r: 1, g: 0, b: 0, a: 0.1 },
    hidden: grid.visible === false
  }
}

/** Another pattern, with the fields it needs that the guide does not have yet, as Figma does. */
export function withPattern(grid: LayoutGrid, pattern: GuidePattern): Partial<LayoutGrid> {
  const axis = pattern === 'ROWS' ? 'Y' : 'X'
  if (pattern === 'GRID') return { pattern, axis, sectionSize: grid.sectionSize || DEFAULT_SQUARE }
  const { alignment, count, offset } = guideView(grid)
  return {
    pattern,
    axis,
    alignment,
    offset,
    count: count > 1 ? count : DEFAULT_GRID_COUNT,
    gutterSize: grid.gutterSize ?? 20
  }
}

/** Another alignment. Stretched sections need a number of them, so Auto gets Figma's default. */
export function withAlignment(grid: LayoutGrid, alignment: GuideAlignment): Partial<LayoutGrid> {
  const changes: Partial<LayoutGrid> = { alignment, type: alignment }
  if (alignment === 'STRETCH' && guideView(grid).autoCount) changes.count = DEFAULT_GRID_COUNT
  return changes
}

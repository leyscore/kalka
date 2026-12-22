import { clamp } from 'es-toolkit/math'

import type { Size } from './primitives'
import type { LayoutGrid } from './types'

/** One edge of a layout guide, across the whole frame. */
export interface LayoutGuideLine {
  axis: 'x' | 'y'
  position: number
}

/** One column or row of a layout guide. */
export interface LayoutGuideSection {
  axis: 'x' | 'y'
  start: number
  end: number
}

/** Past this many a guide is a solid block, and drawing it takes forever. */
const MOST_LINES = 10_000

/** The count that stands for Auto in a `.fig` file: as many sections as the frame has room for. */
export const AUTO_LAYOUT_GRID_COUNT = 2_147_483_647

/** Whether a count is Auto, which the plugin API writes `Infinity`, or `null` once in JSON. */
export function isAutoGridCount(count: number | null | undefined): boolean {
  return count === null || (count !== undefined && count >= AUTO_LAYOUT_GRID_COUNT)
}

/**
 * How many sections a guide asks for, with Auto as {@link AUTO_LAYOUT_GRID_COUNT}. An edit writes
 * `count`, which wins over the `numSections` that came with the file.
 */
export function layoutGridCount({ count, numSections }: LayoutGrid): number {
  const asked = count === undefined ? numSections : count
  return isAutoGridCount(asked) ? AUTO_LAYOUT_GRID_COUNT : (asked ?? 1)
}

/** What a guide draws. Files say so with an axis where the plugin API has a pattern. */
function patternOf({ pattern, axis }: LayoutGrid): 'COLUMNS' | 'ROWS' | 'GRID' {
  if (pattern === 'GRID' || pattern === 'ROWS') return pattern
  return axis === 'Y' ? 'ROWS' : 'COLUMNS'
}

/** The columns or rows of a guide along `length`, before any is drawn. */
class Sections {
  private readonly gutter: number
  private readonly offset: number
  private readonly alignment: string | undefined
  readonly count: number
  readonly size: number

  constructor(
    private readonly length: number,
    private readonly grid: LayoutGrid
  ) {
    this.gutter = grid.gutterSize ?? 0
    this.offset = grid.offset ?? 0
    this.alignment = grid.alignment ?? grid.type
    this.count = this.countSections()
    // Stretched sections share what the margins and gutters leave them.
    this.size =
      this.alignment === 'STRETCH'
        ? (length - this.offset * 2 - this.gutters) / this.count
        : (grid.sectionSize ?? 0)
  }

  private countSections(): number {
    const asked = layoutGridCount(this.grid)
    const count = asked === AUTO_LAYOUT_GRID_COUNT ? this.fittingCount() : asked
    return Number.isFinite(count) ? clamp(Math.floor(count), 0, MOST_LINES) : 0
  }

  /** Figma takes the offset off the side that sections start from, and none when centered. */
  private fittingCount(): number {
    const size = this.grid.sectionSize ?? 0
    if (this.alignment === 'STRETCH' || size <= 0) return 0
    const room = this.alignment === 'CENTER' ? this.length : this.length - this.offset
    return (room + this.gutter) / (size + this.gutter)
  }

  private get gutters(): number {
    return Math.max(0, this.count - 1) * this.gutter
  }

  /** Where the first section starts. */
  get start(): number {
    const rest = this.length - (this.count * this.size + this.gutters)
    if (this.alignment === 'CENTER') return rest / 2 + this.offset
    return this.alignment === 'MAX' ? rest - this.offset : this.offset
  }

  get step(): number {
    return this.size + this.gutter
  }
}

/** The columns or rows that a guide draws on a frame; a square grid has none. */
export function layoutGuideSections(node: Size, grid: LayoutGrid): LayoutGuideSection[] {
  const pattern = patternOf(grid)
  if (grid.visible === false || pattern === 'GRID') return []
  const axis = pattern === 'ROWS' ? 'y' : 'x'
  const sections = new Sections(axis === 'x' ? node.width : node.height, grid)
  const { count, size, start, step } = sections
  if (count <= 0 || size <= 0) return []
  const drawn: LayoutGuideSection[] = []
  for (let index = 0; index < count; index++) {
    const from = start + index * step
    drawn.push({ axis, start: from, end: from + size })
  }
  return drawn
}

function* gridLines(axis: 'x' | 'y', length: number, grid: LayoutGrid): Generator<LayoutGuideLine> {
  const size = grid.sectionSize ?? 0
  if (size <= 0) return
  let position = grid.offset ?? 0
  for (let left = MOST_LINES; left > 0 && position <= length; left--) {
    yield { axis, position }
    position += size
  }
}

/** Every line of a guide: both edges of each section, or the two ways of a square grid. */
export function layoutGuideLines(node: Size, grid: LayoutGrid): LayoutGuideLine[] {
  if (grid.visible !== false && patternOf(grid) === 'GRID') {
    return [...gridLines('x', node.width, grid), ...gridLines('y', node.height, grid)]
  }
  return layoutGuideSections(node, grid).flatMap(({ axis, start, end }) => [
    { axis, position: start },
    { axis, position: end }
  ])
}

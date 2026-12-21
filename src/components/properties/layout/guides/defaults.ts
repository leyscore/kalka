import type { LayoutGrid } from '@kalka/scene-graph'

import { DEFAULT_GRID_COUNT } from '@/app/editor/layout/guides'

/** Figma's new guide: a 10 px grid in translucent red. */
export function defaultLayoutGrid(): LayoutGrid {
  return {
    visible: true,
    color: { r: 1, g: 0, b: 0, a: 0.1 },
    pattern: 'GRID',
    alignment: 'STRETCH',
    count: DEFAULT_GRID_COUNT,
    gutterSize: 20,
    offset: 0,
    sectionSize: 10
  }
}

import * as v from 'valibot'

import { number } from '#core/tools/input'
import { pageLayers } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

import { tally } from './tally'

/** How often each distance is used, and which of them miss the grid; none at all says nothing. */
function measure(distances: number[], grid: number) {
  const uses = tally(distances.filter((distance) => distance > 0)).map(([value, count]) => ({
    value,
    count,
    onGrid: value % grid === 0
  }))
  return { uses, offGrid: uses.flatMap(({ value, onGrid }) => (onGrid ? [] : value)) }
}

export const analyzeSpacing = defineTool({
  name: 'analyze_spacing',
  description:
    'List the gaps and paddings the current page uses, how often, and which of them are off the spacing grid.',
  execution: RUN.read,
  input: v.strictObject({
    grid: v.optional(number('Step of the spacing grid, in px (default: 8)', { above: 0 }))
  }),
  execute(figma, { grid = 8 }) {
    const layers = pageLayers(figma)
    const gaps = measure(
      layers.flatMap((layer) => (layer.layoutMode === 'NONE' ? [] : layer.itemSpacing)),
      grid
    )
    const paddings = measure(
      layers.flatMap(({ paddingTop, paddingRight, paddingBottom, paddingLeft }) => [
        paddingTop,
        paddingRight,
        paddingBottom,
        paddingLeft
      ]),
      grid
    )
    return {
      totalNodes: layers.length,
      gridSize: grid,
      gaps: gaps.uses,
      paddings: paddings.uses,
      offGridGaps: gaps.offGrid,
      offGridPaddings: paddings.offGrid
    }
  }
})

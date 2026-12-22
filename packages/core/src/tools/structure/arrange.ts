import { chunk } from 'es-toolkit/array'
import * as v from 'valibot'

import type { FigmaNodeProxy } from '#core/figma-api'
import { number, oneOf, textList } from '#core/tools/input'
import { existingLayers } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

const DEFAULT_GAP = 40

type Arrangement = 'column' | 'grid' | 'row'

/** How many layers a line of the arrangement holds: a row is one line, a column many of one. */
function layersPerLine(mode: Arrangement, count: number, columns: number | undefined): number {
  if (mode === 'row') return count
  if (mode === 'column') return 1
  return columns ?? Math.ceil(Math.sqrt(count))
}

/** Sets lines of layers under each other from where the first one is, each as tall as its tallest. */
function arrangeLines(lines: FigmaNodeProxy[][], gap: number): void {
  const [[{ x: left, y: top }]] = lines
  let y = top
  for (const line of lines) {
    let x = left
    let tallest = 0
    for (const layer of line) {
      Object.assign(layer, { x, y })
      x += layer.width + gap
      tallest = Math.max(tallest, layer.height)
    }
    y += tallest + gap
  }
}

export const arrangeNodes = defineTool({
  name: 'arrange',
  description:
    'Arrange top-level nodes on the canvas in a grid, row, or column layout. Useful after batch ' +
    'creation to tidy up overlapping frames.',
  execution: RUN.edit,
  input: v.strictObject({
    ids: v.optional(textList('Node IDs to arrange (default: all top-level children)')),
    mode: v.optional(oneOf(['grid', 'row', 'column'], 'Layout mode'), 'grid'),
    gap: v.optional(number(`Spacing between nodes (default: ${DEFAULT_GAP})`)),
    cols: v.optional(
      number('Column count for grid mode (default: auto)', { integer: true, min: 1 })
    )
  }),
  execute(figma, { ids, mode, gap = DEFAULT_GAP, cols }) {
    const layers = ids ? existingLayers(figma, ids) : [...figma.currentPage.children]
    if (layers.length === 0) return { error: 'No nodes to arrange' }
    arrangeLines(chunk(layers, layersPerLine(mode, layers.length, cols)), gap)
    return { arranged: layers.length, mode }
  }
})

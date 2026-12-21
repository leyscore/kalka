import type { Canvas } from 'canvaskit-wasm'

import { readEffectiveFigmaRawField } from '@kalka/fig'
import type { SceneNode } from '@kalka/scene-graph'
import { layoutGridCount, layoutGuideSections } from '@kalka/scene-graph/layout-guides'
import type { Color } from '@kalka/scene-graph/primitives'

import { SELECTION_COLOR } from '#core/constants'

import type { SkiaRenderer } from './renderer'

const DEFAULT_COLOR: Color = { ...SELECTION_COLOR, a: 0.1 }

/** A layout grid as the document model has it, or as a file that was never converted wrote it. */
type AnyGrid = Parameters<typeof layoutGuideSections>[1] & { color?: Color }

/** A layout grid's color and the rectangles it covers, in the frame's own coordinates. */
export interface LayoutGridPaint {
  color: Color
  rects: [x: number, y: number, width: number, height: number][]
}

const isGrid = (value: unknown): value is AnyGrid => typeof value === 'object' && value !== null

function layoutGridsOf(node: SceneNode): AnyGrid[] {
  if (node.layoutGrids.length > 0) return node.layoutGrids
  const saved: unknown = readEffectiveFigmaRawField(node, 'layoutGrids')
  return Array.isArray(saved) ? saved.filter(isGrid) : []
}

/** The lines of a square grid, a pixel wide, first down the frame and then across it. */
function squareGrid({ width, height }: SceneNode, offset: number, size: number) {
  const every = (length: number) => {
    const at: number[] = []
    for (let line = offset; line < length; line += size) at.push(line)
    return at
  }
  return [
    ...every(width).map((x): LayoutGridPaint['rects'][number] => [x, 0, 1, height]),
    ...every(height).map((y): LayoutGridPaint['rects'][number] => [0, y, width, 1])
  ]
}

/** What a grid covers, or null for one that is hidden or has nothing to repeat. */
function gridPaint(node: SceneNode, grid: AnyGrid): LayoutGridPaint | null {
  // An Auto count counts as one here: the sections drawn are as many as fit.
  if (grid.visible === false || layoutGridCount(grid) <= 0) return null
  const { color = DEFAULT_COLOR, offset = 0, sectionSize = 0 } = grid
  const square = grid.pattern === 'GRID'
  const stretches = !square && (grid.alignment ?? grid.type) === 'STRETCH'
  if (sectionSize <= 0 && !stretches) return null
  if (square) return { color, rects: squareGrid(node, offset, sectionSize) }

  const rows = grid.pattern === 'ROWS' || (grid.pattern !== 'COLUMNS' && grid.axis === 'Y')
  const bands = layoutGuideSections(node, { ...grid, axis: rows ? 'Y' : 'X' })
  const rects = bands.map(({ start, end }): LayoutGridPaint['rects'][number] =>
    rows ? [0, start, node.width, end - start] : [start, 0, end - start, node.height]
  )
  return { color, rects }
}

/** What a frame's visible layout grids cover: column and row bands, or a square grid's lines. */
export function layoutGridPaints(node: SceneNode): LayoutGridPaint[] {
  return layoutGridsOf(node).flatMap((grid) => gridPaint(node, grid) ?? [])
}

/** Whether a layer has layout grids to show. */
export function hasLayoutGrids(node: SceneNode): boolean {
  return layoutGridPaints(node).length > 0
}

export function drawLayoutGrids(r: SkiaRenderer, canvas: Canvas, node: SceneNode): void {
  for (const { color, rects } of layoutGridPaints(node)) {
    const paint = r.brushes.shadeWith({ color })
    for (const [x, y, width, height] of rects) canvas.drawRect4f(x, y, x + width, y + height, paint)
  }
}

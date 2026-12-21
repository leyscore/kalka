import type { LayoutAlign, LayoutCounterAlign, SceneNode } from '@kalka/scene-graph'

export type AlignCell = { primary: LayoutAlign; counter: LayoutCounterAlign }

const PLACES = ['MIN', 'CENTER', 'MAX'] as const

/** The nine places of a layout's content, row by row, where the primary axis runs down or across. */
function alignCells(primaryRuns: 'down' | 'across'): readonly AlignCell[] {
  return PLACES.flatMap((row) =>
    PLACES.map((column) =>
      primaryRuns === 'down' ? { primary: row, counter: column } : { primary: column, counter: row }
    )
  )
}

const DOWN = alignCells('down')
const ACROSS = alignCells('across')

export function alignCellsFor(mode: SceneNode['layoutMode'] | undefined): readonly AlignCell[] {
  return mode === 'VERTICAL' ? DOWN : ACROSS
}

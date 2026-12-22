import type { GridTrack } from '@kalka/scene-graph'
import { mergedStyle, pickStyle } from '@kalka/scene-graph/css-model'

import type { DesignElement, DesignNode } from '../types'

/**
 * A table imported as a grid: the layer model has no table layout, and cells placed where the
 * browser measured them would stay that wide while their text grows over the next column. As
 * grid cells in tracks sized by their content, a longer cell widens its whole column, as in the
 * browser.
 */
export interface TableGrid {
  columns: GridTrack[]
  rows: GridTrack[]
  /** Gap between cells: the table's `border-spacing`, nothing once borders collapse. */
  gap: { column: number; row: number }
  cells: TableCell[]
}

export interface TableCell {
  /** The cell, laid out as a row that hugs its content and aligned as the cell aligned it. */
  element: DesignElement
  /** One-based, as CSS grid lines are. */
  column: number
  row: number
  columnSpan: number
  rowSpan: number
}

const ROW_GROUPS = new Set(['thead', 'tbody', 'tfoot'])

function elementChildren(element: DesignElement): DesignElement[] {
  return element.children.filter((child): child is DesignElement => child.type === 'element')
}

/** A row with its group (`thead`, `tbody`), the nearest first: what its cells are drawn over. */
interface TableRow {
  element: DesignElement
  behind: DesignElement[]
}

function rowsOf(table: DesignElement): TableRow[] {
  return elementChildren(table).flatMap((child) => {
    if (child.tagName === 'tr') return [{ element: child, behind: [child] }]
    return ROW_GROUPS.has(child.tagName)
      ? elementChildren(child)
          .filter((row) => row.tagName === 'tr')
          .map((row) => ({ element: row, behind: [row, child] }))
      : []
  })
}

function span(value: string | undefined): number {
  const parsed = Number.parseInt(value ?? '', 10)
  return Number.isFinite(parsed) && parsed > 1 ? parsed : 1
}

const JUSTIFY: Record<string, string> = {
  center: 'center',
  right: 'flex-end',
  end: 'flex-end',
  '-webkit-right': 'flex-end',
  '-webkit-center': 'center'
}

const ALIGN: Record<string, string> = { top: 'flex-start', bottom: 'flex-end' }

const CLEAR = new Set(['', 'transparent', 'rgba(0, 0, 0, 0)'])

/**
 * The background and, once borders collapse, the lines a cell takes from its row, which has no
 * layer of its own in the grid.
 */
function fromRow(cell: DesignElement, { behind }: TableRow, collapsed: boolean) {
  const own = mergedStyle(cell)
  const taken: Record<string, string> = {}
  if (CLEAR.has(pickStyle(own, 'background-color') ?? '')) {
    const color = behind
      .map((element) => pickStyle(mergedStyle(element), 'background-color') ?? '')
      .find((value) => !CLEAR.has(value))
    if (color) taken['background-color'] = color
  }
  const [row] = behind
  if (!collapsed) return taken
  const line = mergedStyle(row)
  for (const side of ['top', 'bottom']) {
    const width = `border-${side}-width`
    if (Number.parseFloat(pickStyle(own, width) ?? '') > 0) continue
    if (!(Number.parseFloat(pickStyle(line, width) ?? '') > 0)) continue
    for (const part of ['width', 'style', 'color']) {
      const value = pickStyle(line, `border-${side}-${part}`)
      if (value) taken[`border-${side}-${part}`] = value
    }
  }
  return taken
}

/** A cell as a row that hugs its content: its text aligned as `text-align` and `vertical-align` had it. */
function cellAsRow(cell: DesignElement, row: TableRow, collapsed: boolean): DesignElement {
  const style = mergedStyle(cell)
  return {
    ...cell,
    computedStyle: {
      ...cell.computedStyle,
      ...fromRow(cell, row, collapsed),
      display: 'flex',
      'flex-direction': 'row',
      'justify-content': JUSTIFY[pickStyle(style, 'text-align') ?? ''] ?? 'flex-start',
      'align-items': ALIGN[pickStyle(style, 'vertical-align') ?? ''] ?? 'center'
    }
  }
}

function bordersCollapse(table: DesignElement): boolean {
  return pickStyle(mergedStyle(table), 'border-collapse') === 'collapse'
}

function borderSpacing(table: DesignElement): { column: number; row: number } {
  if (bordersCollapse(table)) return { column: 0, row: 0 }
  const style = mergedStyle(table)
  const [column = 0, row = column] = (pickStyle(style, 'border-spacing') ?? '')
    .split(/\s+/)
    .map((part) => Number.parseFloat(part))
    .filter((value) => Number.isFinite(value))
  return { column, row }
}

const hugging = (length: number): GridTrack[] =>
  Array.from({ length }, () => ({ sizing: 'AUTO', value: 0 }))

/**
 * The columns of a table: as wide as their content, or, in one its author gave a width, shares of
 * it. A table hands its spare width out by what each column holds, where a grid would give every
 * column as much. A share still grows with a cell too long for it. Eighths of a pixel are what a
 * .fig, which stores shorter numbers, gives back unchanged.
 */
function columnTracks(table: DesignElement, cells: TableCell[], columns: number): GridTrack[] {
  const tracks = hugging(columns)
  const width = pickStyle(table.inlineStyle, 'width') ?? ''
  if (width === '' || width === 'auto') return tracks
  for (const { element, column, columnSpan } of cells) {
    const measured = element.layoutBox?.width ?? 0
    if (columnSpan === 1 && measured > 0)
      tracks[column - 1] = { sizing: 'FR', value: Math.round(measured * 8) / 8 }
  }
  // Next to shares, a column known only from cells across several would take what it holds.
  return tracks.every(({ sizing }) => sizing === 'FR') ? tracks : hugging(columns)
}

/**
 * The grid a measured `<table>` becomes, or null for anything else, or a table whose rows hold
 * something other than cells, which keeps its measured boxes.
 */
export function tableGrid(element: DesignNode): TableGrid | null {
  if (element.type !== 'element' || element.tagName !== 'table' || !element.layoutBox) return null
  const rows = rowsOf(element)
  if (rows.length === 0) return null
  const cells: TableCell[] = []
  const collapsed = bordersCollapse(element)
  // Cells spanning rows take columns of the rows below them, as the table algorithm does.
  const taken = new Set<string>()
  let columns = 0
  for (const [index, row] of rows.entries()) {
    const rowNumber = index + 1
    let column = 1
    for (const cell of elementChildren(row.element)) {
      if (cell.tagName !== 'td' && cell.tagName !== 'th') return null
      while (taken.has(`${rowNumber}:${column}`)) column++
      const columnSpan = span(cell.attrs.colspan)
      const rowSpan = Math.min(span(cell.attrs.rowspan), rows.length - index)
      for (let r = 0; r < rowSpan; r++)
        for (let c = 0; c < columnSpan; c++) taken.add(`${rowNumber + r}:${column + c}`)
      cells.push({
        element: cellAsRow(cell, row, collapsed),
        column,
        row: rowNumber,
        columnSpan,
        rowSpan
      })
      column += columnSpan
      columns = Math.max(columns, column - 1)
    }
  }
  if (cells.length === 0) return null
  return {
    columns: columnTracks(element, cells, columns),
    rows: hugging(rows.length),
    gap: borderSpacing(element),
    cells
  }
}

import { uniq } from 'es-toolkit'

import type { HTMLSource } from '@kalka/engine'

import { insertColumn, moveColumn, removeColumn, setColumnWidth } from './columns'
import { cellsOf, columnCells, readTable, type PageTable, type TableCell } from './grid'
import { insertRow, moveRow, removeRow, type TableSide } from './rows'

/** A change to a table, at a row or a column counted from 0. */
export type PageTableEdit =
  | { kind: 'insertRow' | 'insertColumn'; at: number; side: TableSide }
  | { kind: 'moveRow' | 'moveColumn'; at: number; by: 1 | -1 }
  | { kind: 'removeRows' | 'removeColumns'; at: readonly number[] }
  | { kind: 'columnWidth'; at: number; width: number | null }
  /** Null leaves a side as it is. */
  | { kind: 'cellSize'; cell: number; width: number | null; height: number | null }
  | { kind: 'alignColumn'; at: number; align: 'left' | 'center' | 'right' }

/** Takes several rows or columns away, each read again without those before it. */
function removeEach(
  source: HTMLSource,
  id: number,
  at: readonly number[],
  remove: (source: HTMLSource, table: PageTable, at: number) => unknown
): void {
  for (const place of [...at].toSorted((a, b) => b - a)) {
    const table = readTable(source, id)
    if (table) remove(source, table, place)
  }
}

/** Gives a cell a size, which its whole column and row then have. */
function resizeCell(
  source: HTMLSource,
  table: PageTable,
  { cell: id, height, width }: Extract<PageTableEdit, { kind: 'cellSize' }>
): void {
  const cell = cellsOf(table).find((cell) => cell.id === id)
  if (!cell) return
  // The width of a cell over several columns is theirs.
  if (width !== null && cell.columnSpan === 1) setColumnWidth(source, table, cell.column, width)
  if (height === null) return
  source.edit({ op: 'style', id, name: 'box-sizing', value: 'border-box' })
  source.edit({ op: 'style', id, name: 'height', value: `${height}px` })
}

/** Writes a change to a table into its page. */
export function editTable(source: HTMLSource, id: number, edit: PageTableEdit): void {
  const table = readTable(source, id)
  if (!table) return
  switch (edit.kind) {
    case 'insertRow':
      insertRow(source, table, edit.at, edit.side)
      break
    case 'insertColumn':
      insertColumn(source, table, edit.at, edit.side)
      break
    case 'moveRow':
      moveRow(source, table, edit.at, edit.by)
      break
    case 'moveColumn':
      moveColumn(source, table, edit.at, edit.by)
      break
    case 'removeRows':
      removeEach(source, id, edit.at, removeRow)
      break
    case 'removeColumns':
      removeEach(source, id, edit.at, removeColumn)
      break
    case 'columnWidth':
      setColumnWidth(source, table, edit.at, edit.width)
      break
    case 'cellSize':
      resizeCell(source, table, edit)
      break
    case 'alignColumn':
      for (const cell of columnCells(table, edit.at))
        if (cell.columnSpan === 1)
          source.edit({ op: 'style', id: cell.id, name: 'text-align', value: edit.align })
      break
  }
}

/** The places from 0 to `count` that hold nothing but some of `cells`. */
function wholly(
  count: number,
  cells: ReadonlySet<TableCell>,
  covering: (at: number) => (TableCell | undefined)[]
): number[] {
  return Array.from({ length: count }, (_, at) => at).filter((at) => {
    const held = covering(at).filter((cell) => cell !== undefined)
    return held.length > 0 && held.every((cell) => cells.has(cell))
  })
}

/** Copies the columns selected whole, or else the rows of some cells, next to the last of them. */
export function duplicateCells(
  source: HTMLSource,
  table: PageTable,
  selected: readonly TableCell[]
): void {
  const cells = new Set(selected)
  const columns = wholly(table.columns, cells, (column) => columnCells(table, column))
  const isColumns = columns.length > 0 && table.rows.length > 1
  const places = isColumns ? columns : uniq(selected.map(({ row }) => row))
  for (const place of places.toSorted((a, b) => b - a)) {
    const now = readTable(source, table.id)
    if (now) (isColumns ? insertColumn : insertRow)(source, now, place, 'after')
  }
}

/**
 * Deletes some cells of a table: rows or columns selected whole go, and other cells are emptied,
 * since the ones after them would slide into their places.
 */
export function deleteCells(
  source: HTMLSource,
  table: PageTable,
  selected: readonly TableCell[]
): void {
  const cells = new Set(selected)
  const rows = wholly(table.rows.length, cells, (row) => table.grid[row])
  const columns = wholly(table.columns, cells, (column) => columnCells(table, column))
  removeEach(source, table.id, rows, removeRow)
  removeEach(source, table.id, columns, removeColumn)
  for (const { id } of cells) source.edit({ op: 'content', id, html: '' })
}

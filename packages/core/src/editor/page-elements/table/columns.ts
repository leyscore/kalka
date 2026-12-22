import type { HTMLSource } from '@kalka/engine'

import { copyElement, setSpan } from './copy'
import { columnCells, isHeaderColumn, type PageTable } from './grid'
import type { TableSide } from './rows'

/**
 * Writes a column like the one at `column` next to it, words included. A cell that covers both
 * sides of it grows over it instead.
 */
export function insertColumn(
  source: HTMLSource,
  table: PageTable,
  column: number,
  side: TableSide
): boolean {
  const next = column + 1
  // After the names of the rows comes a column of the table, not more names.
  if (
    side === 'after' &&
    next < table.columns &&
    isHeaderColumn(table, column) &&
    !isHeaderColumn(table, next)
  )
    return insertColumn(source, table, next, 'before')
  const boundary = side === 'before' ? column : column + 1
  const isInside = ({ column, columnSpan }: { column: number; columnSpan: number }) =>
    column < boundary && boundary < column + columnSpan
  let isWritten = false
  for (const cell of columnCells(table, column)) {
    if (isInside(cell)) {
      setSpan(source, cell.id, 'colspan', cell.columnSpan + 1)
      continue
    }
    const { id: row, cells } = table.rows[cell.row]
    const before = side === 'before' ? cell.id : (cells.at(cells.indexOf(cell) + 1)?.id ?? null)
    const made = copyElement(source, cell.id, row, before)
    if (made === null) continue
    isWritten = true
    setSpan(source, made, 'colspan', 1)
  }
  if (!isWritten) return false
  insertColumnElement(source, table, column, side)
  return true
}

function insertColumnElement(
  source: HTMLSource,
  table: PageTable,
  column: number,
  side: TableSide
): void {
  const at = table.columnElements.findIndex(
    (element) => element.column <= column && column < element.column + element.span
  )
  const element = table.columnElements.at(at)
  if (at === -1 || !element) return
  const parent = source.outline().find((node) => node.id === element.id)?.parent
  if (element.span > 1 || parent === table.id || parent === undefined || parent === null) {
    setSpan(source, element.id, 'span', element.span + 1)
    return
  }
  const next = table.columnElements.at(at + 1)
  copyElement(source, element.id, parent, side === 'before' ? element.id : (next?.id ?? null))
}

/** Takes a column away; a cell wider than it covers one column less. */
export function removeColumn(source: HTMLSource, table: PageTable, column: number): boolean {
  if (table.columns < 2) return false
  for (const cell of columnCells(table, column)) {
    if (cell.columnSpan > 1) setSpan(source, cell.id, 'colspan', cell.columnSpan - 1)
    else source.edit({ op: 'remove', id: cell.id })
  }
  const element = table.columnElements.find(
    ({ column: first, span }) => first <= column && column < first + span
  )
  if (element && element.span > 1) setSpan(source, element.id, 'span', element.span - 1)
  else if (element) source.edit({ op: 'remove', id: element.id })
  return true
}

/** Whether a column can trade places with the next or the one before: no cell covers more. */
export function canMoveColumn(table: PageTable, column: number, by: 1 | -1): boolean {
  const other = column + by
  if (other < 0 || other >= table.columns) return false
  return table.grid.every((row) =>
    [row[column], row[other]].every((cell) => cell?.columnSpan === 1 && cell.rowSpan === 1)
  )
}

export function moveColumn(
  source: HTMLSource,
  table: PageTable,
  column: number,
  by: 1 | -1
): boolean {
  if (!canMoveColumn(table, column, by)) return false
  const left = by === 1 ? column : column - 1
  for (const [at, row] of table.grid.entries()) {
    const [cell, next] = [row[left], row[left + 1]]
    if (cell && next)
      source.edit({ op: 'move', id: next.id, parent: table.rows[at].id, before: cell.id })
  }
  const [first, second] = [left, left + 1].map((at) =>
    table.columnElements.find((element) => element.column === at && element.span === 1)
  )
  const parent = source.outline().find((node) => node.id === first?.id)?.parent ?? null
  if (first && second && parent !== null && parent !== table.id)
    source.edit({ op: 'move', id: second.id, parent, before: first.id })
  return true
}

/**
 * Gives a column a width in pixels, on the first of its cells, and takes away the width others
 * were given one by one; null leaves it to the browser.
 */
export function setColumnWidth(
  source: HTMLSource,
  table: PageTable,
  column: number,
  width: number | null
): boolean {
  const cells = columnCells(table, column).filter(({ columnSpan }) => columnSpan === 1)
  const first = cells.at(0)
  if (!first) return false
  const style = (id: number, name: string, value: string | null) =>
    source.edit({ op: 'style', id, name, value })
  // The width of a layer holds its padding; that of a cell only does when told so.
  style(first.id, 'box-sizing', width === null ? null : 'border-box')
  style(first.id, 'width', width === null ? null : `${width}px`)
  for (const { id } of cells.slice(1)) style(id, 'width', null)
  const element = table.columnElements.find((element) => element.column === column)
  if (element?.span === 1) style(element.id, 'width', null)
  return true
}

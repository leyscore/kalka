import { uniq } from 'es-toolkit'

import type { HTMLSource } from '@kalka/engine'

import { copyElement, setSpan } from './copy'
import { isHeaderRow, type PageTable, type TableCell, type TableRow } from './grid'

/** Which side of a row or column a new one goes, in the order they are read. */
export type TableSide = 'before' | 'after'

/** The cells that start above a row and cover it. */
const reachingInto = (table: PageTable, row: number): TableCell[] =>
  uniq(table.grid[row].flatMap((cell) => (cell && cell.row < row ? [cell] : [])))

const follows = (table: PageTable, row: number): TableRow | undefined => {
  const next = table.rows.at(row + 1)
  return next?.section.id === table.rows[row]?.section.id ? next : undefined
}

/** The first cell of a row past a column, before which a cell of that column goes. */
const cellPast = ({ cells }: TableRow, column: number) =>
  cells.find((cell) => cell.column > column)?.id ?? null

/**
 * Writes a row like the one at `row` next to it, words included: a cell with none could not be
 * typed in. Cells that cover both sides of it grow over it instead.
 */
export function insertRow(
  source: HTMLSource,
  table: PageTable,
  row: number,
  side: TableSide
): boolean {
  const beside = table.rows[row]
  const under = table.rows.at(row + 1)
  // Under the names of the columns comes a row of the table, not more names.
  if (side === 'after' && under && isHeaderRow(beside) && !isHeaderRow(under))
    return insertRow(source, table, row + 1, 'before')
  const next = follows(table, row)
  const before = side === 'before' ? beside.id : (next?.id ?? null)
  const made = copyElement(source, beside.id, beside.section.id, before)
  if (made === null) return false
  const copies = source
    .elements(made)
    .filter((node) => node.parent === made && node.name !== undefined)
    .map((node) => node.id)
  const above = reachingInto(table, row)
  for (const [at, cell] of beside.cells.entries()) {
    if (cell.rowSpan === 1) continue
    if (side === 'before') setSpan(source, copies[at], 'rowspan', 1)
    else {
      source.edit({ op: 'remove', id: copies[at] })
      setSpan(source, cell.id, 'rowspan', cell.rowSpan + 1)
    }
  }
  for (const cell of above) {
    const isLast = cell.row + cell.rowSpan - 1 === row
    if (side === 'before' || !isLast) {
      setSpan(source, cell.id, 'rowspan', cell.rowSpan + 1)
      continue
    }
    // The copies of the cells that grew over the new row are gone from it.
    const at = beside.cells.findIndex((other) => other.column > cell.column && other.rowSpan === 1)
    const copy = copyElement(source, cell.id, made, at === -1 ? null : copies[at])
    if (copy !== null) setSpan(source, copy, 'rowspan', 1)
  }
  return true
}

/** Takes a row away; what its tall cells say goes on in the row under it. */
export function removeRow(source: HTMLSource, table: PageTable, row: number): boolean {
  const gone = table.rows[row]
  if (table.rows.length < 2) return false
  const next = follows(table, row)
  // From the left, so that those that go before the same cell stay in order.
  for (const cell of gone.cells) {
    if (cell.rowSpan === 1 || !next) continue
    setSpan(source, cell.id, 'rowspan', cell.rowSpan - 1)
    source.edit({ op: 'move', id: cell.id, parent: next.id, before: cellPast(next, cell.column) })
  }
  for (const cell of reachingInto(table, row)) setSpan(source, cell.id, 'rowspan', cell.rowSpan - 1)
  const { section } = gone
  const isAlone = table.rows.filter((other) => other.section.id === section.id).length === 1
  return (
    source.edit({ op: 'remove', id: isAlone && section.written ? section.id : gone.id }) ===
    undefined
  )
}

/**
 * Whether a row can trade places with the one above or under it: in the same part of the table,
 * and no cell is on both sides of either.
 */
export function canMoveRow(table: PageTable, row: number, by: 1 | -1): boolean {
  const other = table.rows.at(row + by)
  if (row + by < 0 || other?.section.id !== table.rows[row]?.section.id) return false
  return [row, row + by].every((at) => table.grid[at].every((cell) => (cell?.rowSpan ?? 1) === 1))
}

export function moveRow(source: HTMLSource, table: PageTable, row: number, by: 1 | -1): boolean {
  if (!canMoveRow(table, row, by)) return false
  const [upper, lower] = by === 1 ? [row, row + 1] : [row - 1, row]
  const { id, section } = table.rows[lower]
  const before = table.rows[upper].id
  return source.edit({ op: 'move', id, parent: section.id, before }) === undefined
}

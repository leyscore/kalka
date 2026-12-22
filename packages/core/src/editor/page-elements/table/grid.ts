import { uniq } from 'es-toolkit'

import type { HTMLSource } from '@kalka/engine'

import { readElement, type PageElement } from '#core/editor/page-elements/tree'

/** A cell with the rows and columns it covers, counted from 0. */
export interface TableCell {
  id: number
  isHeader: boolean
  row: number
  column: number
  rowSpan: number
  columnSpan: number
  attributes: Readonly<Partial<Record<string, string>>>
}

export interface TableRow {
  id: number
  written: boolean
  /** The part of the table it is in, which rows and tall cells never leave. */
  section: { id: number; tag: string; written: boolean }
  /** The cells that start in it. */
  cells: TableCell[]
}

/** The widths a table gives its columns before any cell, one element for one or several. */
export interface TableColumnElement {
  id: number
  column: number
  span: number
}

/** A table of a page, its cells placed as a browser places them. */
export interface PageTable {
  id: number
  rows: TableRow[]
  columns: number
  /** The cell that covers each place, by row and then column. */
  grid: (TableCell | undefined)[][]
  columnElements: TableColumnElement[]
}

const SECTION_ORDER: Readonly<Record<string, number>> = { thead: 0, tfoot: 2 }

/** How many rows or columns an attribute says a cell covers. */
export function spanOf(value: string | undefined): number {
  const span = Number.parseInt(value ?? '', 10)
  return span > 1 ? span : 1
}

/** The parts of a table from its top to its foot, wherever in its code they are. */
function sectionsOf(table: PageElement): PageElement[] {
  const sections = table.children.filter(({ tag }) => ['thead', 'tbody', 'tfoot'].includes(tag))
  const place = ({ tag }: PageElement) => SECTION_ORDER[tag] ?? 1
  return sections.toSorted((a, b) => place(a) - place(b))
}

function columnElementsOf(table: PageElement): TableColumnElement[] {
  const elements = table.children
    .filter(({ tag }) => tag === 'colgroup')
    .flatMap((group) => {
      const columns = group.children.filter(({ tag }) => tag === 'col')
      return columns.length > 0 ? columns : [group]
    })
  let column = 0
  return elements.map(({ id, attributes }) => {
    const span = spanOf(attributes.span)
    column += span
    return { id, span, column: column - span }
  })
}

/** Reads a table; null for an element that is none, or that has no cell. */
export function readTable(source: HTMLSource, id: number): PageTable | null {
  const table = readElement(source, id)
  if (table?.tag !== 'table') return null
  const rows: TableRow[] = []
  const grid: (TableCell | undefined)[][] = []
  let columns = 0
  for (const section of sectionsOf(table)) {
    const own = section.children.filter(({ tag }) => tag === 'tr')
    const first = rows.length
    for (const _ of own) grid.push([])
    for (const [at, element] of own.entries()) {
      const row = first + at
      const cells: TableCell[] = []
      let column = 0
      for (const { id, tag, attributes } of element.children) {
        while (grid[row][column]) column++
        const columnSpan = spanOf(attributes.colspan)
        const left = own.length - at
        const rowSpan =
          attributes.rowspan === '0' ? left : Math.min(spanOf(attributes.rowspan), left)
        const cell = { id, isHeader: tag === 'th', row, column, rowSpan, columnSpan, attributes }
        cells.push(cell)
        for (let down = 0; down < rowSpan; down++)
          for (let along = 0; along < columnSpan; along++) grid[row + down][column + along] ??= cell
        column += columnSpan
        columns = Math.max(columns, column)
      }
      const { id, written } = element
      rows.push({ id, written, section, cells })
    }
  }
  if (columns === 0) return null
  return { id, rows, columns, grid, columnElements: columnElementsOf(table) }
}

export const cellsOf = (table: PageTable): TableCell[] => table.rows.flatMap(({ cells }) => cells)

/** The cells that cover a column, from the top. */
export function columnCells(table: PageTable, column: number): TableCell[] {
  return uniq(table.grid.flatMap((row) => row[column] ?? []))
}

/** Whether a row only names the columns under it. */
export const isHeaderRow = ({ section, cells }: TableRow): boolean =>
  section.tag === 'thead' || (cells.length > 0 && cells.every(({ isHeader }) => isHeader))

/** Whether a column only names the rows beside it. */
export function isHeaderColumn(table: PageTable, column: number): boolean {
  const cells = columnCells(table, column).filter(({ row }) => !isHeaderRow(table.rows[row]))
  return cells.length > 0 && cells.every(({ isHeader }) => isHeader)
}

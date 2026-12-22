import { useStore } from '@nanostores/vue'
import { uniq } from 'es-toolkit'

import {
  canMoveColumn,
  canMoveRow,
  columnCells,
  type Editor,
  type PageTableEdit,
  type SelectedTable
} from '@kalka/core/editor'

import { useEditor } from '#vue/editor/context'
import { panelMessages } from '#vue/i18n'
import { useSceneComputed } from '#vue/internal/scene-computed/use'

/** One thing to do to the rows or columns of a table. */
export interface PageTableAction {
  id: string
  label: string
  /** What the action does, for the icon that stands for it. */
  kind: 'before' | 'after' | 'back' | 'forth' | 'delete'
  disabled: boolean
  run: () => void
}

interface PageTableColumn {
  at: number
  width: number
  align: 'left' | 'center' | 'right'
}

/** The table of a page kept as it was written that is selected, or whose cells are. */
export interface PageTableSelection {
  rows: PageTableAction[]
  columns: PageTableAction[]
  /** The one column the selected cells are in. */
  column: PageTableColumn | null
  edit: (edit: PageTableEdit) => void
}

/** The rows or columns that cells cover, given where each starts and how many it covers. */
const covered = (spans: readonly (readonly [start: number, count: number])[]): number[] =>
  uniq(
    spans.flatMap(([start, count]) => Array.from({ length: count }, (_, at) => start + at))
  ).toSorted((a, b) => a - b)

const ALIGNMENTS = { MIN: 'left', CENTER: 'center', MAX: 'right' } as const

/** A column as the cell of it that is alone in it draws it. */
function selectedColumn(
  { graph }: Pick<Editor, 'graph'>,
  { layer, table }: SelectedTable,
  at: number
): PageTableColumn | null {
  const cell = columnCells(table, at).find(({ columnSpan }) => columnSpan === 1)
  const drawn = graph.getChildren(layer).find(({ writtenElement }) => writtenElement === cell?.id)
  if (!drawn) return null
  const { primaryAxisAlign, width } = drawn
  const align = primaryAxisAlign === 'SPACE_BETWEEN' ? 'left' : ALIGNMENTS[primaryAxisAlign]
  return { at, align, width: Math.round(width) }
}

/** What can be done to the table that is selected, or null when there is none. */
export function usePageTable() {
  const editor = useEditor()
  const messages = useStore(panelMessages)

  return useSceneComputed((): PageTableSelection | null => {
    const ids = [...editor.state.selectedIds]
    const selected = editor.pageTable(ids)
    if (!selected) return null
    const { cells, layer, table } = selected
    const t = messages.value
    const edit = (change: PageTableEdit) => void editor.editPageTable(layer, change)
    const action = (
      id: string,
      kind: PageTableAction['kind'],
      label: string,
      change: PageTableEdit,
      disabled = false
    ): PageTableAction => ({ id, kind, label, disabled, run: () => edit(change) })

    const rows = covered(cells.map(({ row, rowSpan }) => [row, rowSpan]))
    const columns = covered(cells.map(({ column, columnSpan }) => [column, columnSpan]))
    // With no cell selected, what is added goes first or last.
    const top = rows.at(0) ?? 0
    const left = columns.at(0) ?? 0
    const bottom = rows.at(-1) ?? table.rows.length - 1
    const right = columns.at(-1) ?? table.columns - 1
    const rowStays = (by: 1 | -1) => rows.length !== 1 || !canMoveRow(table, top, by)
    const columnStays = (by: 1 | -1) => columns.length !== 1 || !canMoveColumn(table, left, by)
    const stays = (places: readonly number[], count: number) =>
      places.length === 0 || places.length >= count

    return {
      rows: [
        action('row-above', 'before', t.tableRowAbove, {
          kind: 'insertRow',
          at: top,
          side: 'before'
        }),
        action('row-below', 'after', t.tableRowBelow, {
          kind: 'insertRow',
          at: bottom,
          side: 'after'
        }),
        action('row-up', 'back', t.tableRowUp, { kind: 'moveRow', at: top, by: -1 }, rowStays(-1)),
        action(
          'row-down',
          'forth',
          t.tableRowDown,
          { kind: 'moveRow', at: top, by: 1 },
          rowStays(1)
        ),
        action(
          'row-delete',
          'delete',
          t.tableRowDelete,
          { kind: 'removeRows', at: rows },
          stays(rows, table.rows.length)
        )
      ],
      columns: [
        action('column-before', 'before', t.tableColumnBefore, {
          kind: 'insertColumn',
          at: left,
          side: 'before'
        }),
        action('column-after', 'after', t.tableColumnAfter, {
          kind: 'insertColumn',
          at: right,
          side: 'after'
        }),
        action(
          'column-left',
          'back',
          t.tableColumnLeft,
          { kind: 'moveColumn', at: left, by: -1 },
          columnStays(-1)
        ),
        action(
          'column-right',
          'forth',
          t.tableColumnRight,
          { kind: 'moveColumn', at: left, by: 1 },
          columnStays(1)
        ),
        action(
          'column-delete',
          'delete',
          t.tableColumnDelete,
          { kind: 'removeColumns', at: columns },
          stays(columns, table.columns)
        )
      ],
      column: columns.length === 1 ? selectedColumn(editor, selected, left) : null,
      edit
    }
  })
}

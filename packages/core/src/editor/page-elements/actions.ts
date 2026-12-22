import { editWritten, type SceneNode, type WrittenHTML } from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'
import type { createUndoActions } from '#core/editor/undo'

import { createPageChanges } from './change'
import { disclosedLayers, disclosureOf, type PageDisclosure } from './closed'
import { movingLayer } from './containers'
import {
  editField,
  readField,
  shownField,
  TYPED_INPUTS,
  type PageField,
  type PageFieldEdit
} from './fields'
import { deleteCells, duplicateCells, editTable, type PageTableEdit } from './table/edit'
import { cellsOf } from './table/grid'
import { selectedTable, type SelectedTable } from './table/place'
import { layerElement } from './tree'

/** A form control and the layer it is. */
export interface SelectedField {
  layer: string
  field: PageField
}

/** What undoing each change to a table is called. */
const TABLE_LABELS: Readonly<Record<PageTableEdit['kind'], string>> = {
  insertRow: 'Add row',
  insertColumn: 'Add column',
  moveRow: 'Move row',
  moveColumn: 'Move column',
  removeRows: 'Delete row',
  removeColumns: 'Delete column',
  columnWidth: 'Column width',
  cellSize: 'Resize',
  alignColumn: 'Column alignment'
}

/** The words put in an empty control or cell for a person to type over. */
const SAMPLE_TEXT = 'Text'

/** Whether a control shows words of its own that a person can type over on the canvas. */
const showsText = ({ tag, type, attributes }: PageField) =>
  tag === 'textarea' ||
  (tag === 'input' && TYPED_INPUTS.has(type) && type !== 'password') ||
  (tag === 'select' && !('multiple' in attributes))

/** Commands on the form controls and tables of pages drawn from their own code. */
export function createPageElementActions(
  ctx: EditorContext,
  undo: ReturnType<typeof createUndoActions>,
  {
    deleteSelected,
    duplicateSelected
  }: { deleteSelected: () => void; duplicateSelected: () => void }
) {
  const changePage = createPageChanges(ctx, undo)

  /** The control a layer is, or whose words it shows; null for any other layer. */
  function pageField(id: string): SelectedField | null {
    const { graph } = ctx
    const layer = graph.getNode(id)
    if (!layer) return null
    const shown = shownField(graph, layer)
    if (shown && layer.parentId) return { layer: layer.parentId, field: shown }
    const place = layer.type === 'TEXT' ? null : layerElement(graph, id)
    const field = place && readField(place.source, place.element)
    return field ? { layer: id, field } : null
  }

  const pageTable = (ids: Iterable<string> = ctx.state.selectedIds): SelectedTable | null =>
    selectedTable(ctx.graph, ids)

  /** The dialog, `<details>` or popover a layer is, or that shows it; null for any other layer. */
  function pageDisclosure(id: string): PageDisclosure | null {
    const { graph } = ctx
    const layer = graph.getNode(id)
    if (!layer) return null
    const parent = layer.parentId ? disclosureOf(graph, layer.parentId) : null
    // Its label is all there is to click of a closed one.
    return disclosureOf(graph, id) ?? (parent?.kind === 'details' ? parent : null)
  }

  /** Selects what a closed dialog or `<details>` holds, which opens it on the canvas. */
  function selectDisclosed(id: string): void {
    const disclosure = pageDisclosure(id)
    const layer = disclosure && disclosedLayers(ctx.graph, disclosure).at(0)
    if (layer) ctx.setSelectedIds(new Set([layer.id]))
    ctx.requestRender()
  }

  async function editPageField(id: string, edit: PageFieldEdit): Promise<boolean> {
    const selected = pageField(id)
    const place = selected && layerElement(ctx.graph, selected.layer)
    if (!place) return false
    return changePage(place.artboard.id, 'Edit field', (source) =>
      editField(source, place.element, edit)
    )
  }

  async function editPageTable(id: string, edit: PageTableEdit): Promise<boolean> {
    const selected = pageTable([id])
    if (!selected) return false
    const { artboard, table } = selected
    return changePage(artboard.id, TABLE_LABELS[edit.kind], (source) =>
      editTable(source, table.id, edit)
    )
  }

  /** Has a dialog or a `<details>` of a page start open, or closed. */
  async function setPageDisclosure(id: string, isOpen: boolean): Promise<boolean> {
    const disclosure = pageDisclosure(id)
    if (!disclosure || disclosure.kind === 'popover' || disclosure.isOpen === isOpen) return false
    return changePage(disclosure.artboard.id, isOpen ? 'Open' : 'Close', (source) =>
      source.edit({
        op: 'attribute',
        id: disclosure.element,
        name: 'open',
        value: isOpen ? '' : null
      })
    )
  }

  /**
   * Draws a change to a table from the code its page had, `from`, while a gesture goes on;
   * nothing is recorded, and a null `edit` draws the page as it was.
   */
  function previewPageTable(id: string, from: WrittenHTML, edit: PageTableEdit | null): void {
    const selected = pageTable([id])
    if (!selected) return
    const { artboard, table } = selected
    const written = edit ? editWritten(from, (source) => editTable(source, table.id, edit)) : from
    ctx.graph.updateNodePreview(artboard.id, { written })
  }

  /** The table whose cells are the selection, rather than something in them. */
  function selectedCells(): SelectedTable | null {
    const { graph, state } = ctx
    const selected = pageTable()
    const elements = new Set(selected?.cells.map((cell) => cell.id))
    const layers = Array.from(state.selectedIds, (id) => graph.getNode(id))
    const isCells = layers.every(
      (layer) => layer && !layer.locked && elements.has(layer.writtenElement ?? -1)
    )
    return isCells ? selected : null
  }

  /** Duplicates what is selected; cells of a table with their whole row, or column. */
  function duplicateSelection(): void {
    const selected = selectedCells()
    if (!selected) duplicateSelected()
    else
      void changePage(selected.artboard.id, 'Duplicate', (source) =>
        duplicateCells(source, selected.table, selected.cells)
      )
  }

  /** Deletes what is selected; cells of a table empty, or go with their whole row or column. */
  function deleteSelection(): void {
    const selected = selectedCells()
    if (!selected) {
      deleteSelected()
      return
    }
    const { artboard, cells, layer, table } = selected
    if (cells.length === cellsOf(table).length) {
      ctx.setSelectedIds(new Set([layer]))
      deleteSelected()
      return
    }
    void changePage(artboard.id, 'Delete', (source) => deleteCells(source, table, cells))
  }

  /** The place of a control or a cell with no words in it that a person could type in. */
  function emptyPageElement(id: string) {
    const layer = ctx.graph.getNode(id)
    if (!layer || layer.locked || layer.childIds.length > 0) return null
    const place = layerElement(ctx.graph, id)
    if (!place) return null
    const field = readField(place.source, place.element)
    const isCell = pageTable([id])?.cells.some((cell) => cell.id === place.element)
    return isCell || (field && showsText(field)) ? { ...place, field } : null
  }

  /** Whether a layer is a control or a cell with no words in it that a person could type in. */
  const isEmptyPageElement = (id: string): boolean => emptyPageElement(id) !== null

  /**
   * Puts words in an empty control or cell and returns the text layer they are, to type over;
   * null for any other layer.
   */
  async function fillEmptyPageElement(id: string): Promise<SceneNode | null> {
    const place = emptyPageElement(id)
    if (!place) return null
    const { artboard, element, field } = place
    const isDone = await changePage(artboard.id, 'Edit text', (source) => {
      if (field?.tag === 'select')
        editField(source, field.id, { kind: 'addOption', label: SAMPLE_TEXT })
      else if (field) editField(source, field.id, { kind: 'value', value: SAMPLE_TEXT })
      else source.edit({ op: 'content', id: element, html: SAMPLE_TEXT })
    })
    const text = isDone ? ctx.graph.getChildren(id).at(0) : undefined
    return text?.type === 'TEXT' ? text : null
  }

  return {
    pageField,
    pageTable,
    pageDisclosure,
    setPageDisclosure,
    selectDisclosed,
    editPageField,
    editPageTable,
    previewPageTable,
    isEmptyPageElement,
    fillEmptyPageElement,
    /** The layer that moves when one is moved: the field of its words, the table of a cell. */
    movingLayer: (id: string) => movingLayer(ctx.graph, id),
    duplicateSelected: duplicateSelection,
    deleteSelected: deleteSelection
  }
}

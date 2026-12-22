import type { Editor, PageTableEdit } from '@kalka/core/editor'
import type { Rect } from '@kalka/scene-graph/primitives'

import type { DragResize } from '#vue/shared/input/types'

/** The change that gives a cell the size dragged to; null when the layer is no cell of a table. */
function cellSizeEdit({ before, nodeId }: DragResize, rect: Rect, editor: Editor) {
  const element = editor.graph.getNode(nodeId)?.writtenElement
  const table = editor.pageTable([nodeId])
  if (element == null || !table?.cells.some((cell) => cell.id === element)) return null
  const edit: PageTableEdit = {
    kind: 'cellSize',
    cell: element,
    width: rect.width === before.width ? null : Math.round(rect.width),
    height: rect.height === before.height ? null : Math.round(rect.height)
  }
  return { edit, page: table.artboard.written }
}

/**
 * Shows a cell of a table at the size dragged to, with the whole column and row it is in, which
 * only the page can lay out. False for any other layer.
 */
export function previewCellResize(d: DragResize, rect: Rect, editor: Editor): boolean {
  const resized = cellSizeEdit(d, rect, editor)
  if (!resized) return false
  const page = d.cell?.page ?? resized.page
  if (!page) return false
  d.cell = { edit: resized.edit, page }
  editor.previewPageTable(d.nodeId, page, resized.edit)
  editor.requestRepaint()
  return true
}

/** Records the size a cell was dragged to; false when the drag was not of a cell. */
export function commitCellResize({ cell, nodeId }: DragResize, editor: Editor): boolean {
  if (!cell) return false
  editor.previewPageTable(nodeId, cell.page, null)
  void editor.editPageTable(nodeId, cell.edit)
  return true
}

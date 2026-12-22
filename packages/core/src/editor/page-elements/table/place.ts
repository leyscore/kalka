import { uniq } from 'es-toolkit'

import type { SceneGraph } from '@kalka/scene-graph'

import { layerElement, type LayerElement } from '#core/editor/page-elements/tree'

import { cellsOf, readTable, type PageTable, type TableCell } from './grid'

/** A table of a page with what is selected of it. */
export interface SelectedTable extends LayerElement {
  /** The layer the table is. */
  layer: string
  table: PageTable
  /** The cells selected, or that hold what is; none for the table itself. */
  cells: TableCell[]
}

/** The table a layer is, or is a cell of or in; the innermost one. */
function tableAround(graph: SceneGraph, id: string): Omit<SelectedTable, 'cells'> | null {
  for (let at: string | null = id; at !== null;) {
    const layer = graph.getNode(at)
    if (!layer || layer.written) return null
    const place = layerElement(graph, at)
    const table = place?.tag === 'table' ? readTable(place.source, place.element) : null
    if (place && table) return { ...place, layer: at, table }
    at = layer.parentId
  }
  return null
}

/** The cell a layer is, or is in. */
function cellAround(graph: SceneGraph, id: string, cells: readonly TableCell[]) {
  for (let layer = graph.getNode(id); layer; layer = graph.getNode(layer.parentId ?? '')) {
    const element = layer.writtenElement
    const cell = cells.find((cell) => cell.id === element)
    if (cell) return cell
  }
  return undefined
}

/** The table layers are cells of; null when some are in none, or in another one. */
export function selectedTable(graph: SceneGraph, ids: Iterable<string>): SelectedTable | null {
  const layers = [...ids]
  const first = layers.at(0)
  const found = first === undefined ? null : tableAround(graph, first)
  if (!found) return null
  if (layers.some((id) => tableAround(graph, id)?.layer !== found.layer)) return null
  const cells = cellsOf(found.table)
  const selected = layers.flatMap((id) =>
    id === found.layer ? [] : (cellAround(graph, id, cells) ?? [])
  )
  return { ...found, cells: uniq(selected) }
}

import type { SceneGraph } from '@kalka/scene-graph'

import { layerElement } from './tree'

/** Elements that only hold what belongs to them: the words of a field, the rows of a table. */
const CLOSED: ReadonlySet<string> = new Set([
  'input',
  'textarea',
  'select',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr'
])
const CELLS: ReadonlySet<string> = new Set(['td', 'th'])

/** Whether a layer is an element no other layer can go in or come out of. */
export function isClosedElement(graph: SceneGraph, id: string): boolean {
  const tag = layerElement(graph, id)?.tag
  return tag !== undefined && CLOSED.has(tag)
}

/**
 * The layer that moves when one is moved: the field its words are in, or the table a cell is in,
 * since neither has a place of its own.
 */
export function movingLayer(graph: SceneGraph, id: string): string {
  const layer = graph.getNode(id)
  if (!layer?.parentId) return id
  const { parentId, writtenElement } = layer
  const around = layerElement(graph, parentId)?.tag
  const isCellWords =
    layer.type === 'TEXT' && writtenElement === null && around !== undefined && CELLS.has(around)
  return isCellWords || isClosedElement(graph, parentId) ? movingLayer(graph, parentId) : id
}

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { drawingHolding } from './drawings'
import { layerElement } from './tree'

/**
 * Elements that only hold what belongs to them: the words of a field, the rows of a table, what a
 * `<use>` draws.
 */
const CLOSED: ReadonlySet<string> = new Set([
  'input',
  'textarea',
  'select',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'text',
  'use'
])
const CELLS: ReadonlySet<string> = new Set(['td', 'th'])

/** Whether all these layers are drawn in the SVG that holds the layer `id`, or is it. */
function areInSameDrawing(graph: SceneGraph, id: string, layers: readonly string[]): boolean {
  const drawing = drawingHolding(graph, id)
  if (!drawing) return false
  return layers.every((other) => {
    const parentId = graph.getNode(other)?.parentId ?? null
    return drawingHolding(graph, parentId)?.id === drawing.id
  })
}

/**
 * Whether a layer is an element that others cannot go in or come out of. An SVG only takes the
 * shapes it draws already: `layers` are the ones that would go in.
 */
export function isClosedElement(
  graph: SceneGraph,
  id: string,
  layers: readonly string[] = []
): boolean {
  const tag = layerElement(graph, id)?.tag
  if (tag !== undefined && CLOSED.has(tag)) return true
  if (!drawingHolding(graph, id)) return false
  return layers.length === 0 || !areInSameDrawing(graph, id, layers)
}

/** The SVG all these layers are shapes of, which they stay in wherever they are dropped. */
export function drawingOf(graph: SceneGraph, layers: readonly string[]): SceneNode | null {
  const parentId = graph.getNode(layers.at(0) ?? '')?.parentId ?? null
  const drawing = drawingHolding(graph, parentId)
  return drawing && areInSameDrawing(graph, drawing.id, layers) ? drawing : null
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
  return isCellWords || isClosedElement(graph, parentId, [id]) ? movingLayer(graph, parentId) : id
}

/**
 * The `<use>` that draws a layer, and the layer itself for one that none does: what a `<use>`
 * draws is in the code once, for all of them, so one goes whole.
 */
export function drawnByUse(graph: SceneGraph, id: string): string {
  let whole = id
  let parentId = graph.getNode(id)?.parentId
  if (!drawingHolding(graph, parentId ?? null)) return id
  for (; parentId; parentId = graph.getNode(parentId)?.parentId) {
    if (graph.getNode(parentId)?.type !== 'GROUP') return whole
    if (layerElement(graph, parentId)?.tag === 'use') whole = parentId
  }
  return whole
}

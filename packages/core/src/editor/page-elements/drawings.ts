import {
  keepsWrittenHTML,
  writtenArtboard,
  writtenSource,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

/**
 * The layer of the `<svg>` that holds the layer `id`, or is it, in a page kept as it was written.
 * Null for a layer that no SVG of the page draws.
 */
export function drawingHolding(graph: SceneGraph, id: string | null): SceneNode | null {
  if (!keepsWrittenHTML()) return null
  let layer = id ? graph.getNode(id) : undefined
  // Only groups stand between a shape and its SVG.
  while (layer?.type === 'GROUP' && layer.parentId) layer = graph.getNode(layer.parentId)
  if (layer?.type !== 'FRAME' || layer.writtenElement === null) return null
  const { written } = writtenArtboard(graph, layer) ?? {}
  const source = written && writtenSource(written)
  return source?.element(layer.writtenElement)?.name === 'svg' ? layer : null
}

/** The layer of the `<svg>` a shape is drawn in; null for the layer of the `<svg>` itself. */
export const drawingAround = (graph: SceneGraph, { parentId }: SceneNode): SceneNode | null =>
  drawingHolding(graph, parentId)

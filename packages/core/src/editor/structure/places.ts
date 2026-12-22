import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

/** Where a layer was before a command moved it. */
interface Place {
  id: string
  parentId: string
  index: number
  x: number
  y: number
}

/** The places of these layers, lowest in the stack first; layers without a parent have none. */
export function placesOf(graph: SceneGraph, layers: readonly SceneNode[]): Place[] {
  const places: Place[] = []
  for (const { id, parentId, x, y } of layers) {
    const siblings = parentId ? graph.getNode(parentId)?.childIds : undefined
    if (parentId && siblings) places.push({ id, parentId, index: siblings.indexOf(id), x, y })
  }
  return places.sort((a, b) => a.index - b.index)
}

/**
 * Puts layers back in their places. `container`, the layer a command made to hold them, goes once
 * they have left it and before they line up in the stack, where it would shift them.
 */
export function returnToPlaces(graph: SceneGraph, places: readonly Place[], container?: string) {
  for (const { id, parentId, x, y } of places) {
    graph.reparentNode(id, parentId)
    graph.updateNode(id, { x, y })
  }
  if (container) graph.deleteNode(container)
  // Lowest first, so everything below a layer is there when it takes its index.
  for (const { id, parentId, index } of places) graph.insertChildAt(id, parentId, index)
}

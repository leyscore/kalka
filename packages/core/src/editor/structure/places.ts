import { pick } from 'es-toolkit'

import { TRANSFORM_FIELDS, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

/** Where a layer was before a command moved it, with what a change of parent sets on it. */
interface Place extends Pick<SceneNode, (typeof TRANSFORM_FIELDS)[number]> {
  id: string
  parentId: string
  index: number
}

/** The places of these layers, lowest in the stack first; layers without a parent have none. */
export function placesOf(graph: SceneGraph, layers: readonly SceneNode[]): Place[] {
  const places: Place[] = []
  for (const layer of layers) {
    const { id, parentId } = layer
    const siblings = parentId ? graph.getNode(parentId)?.childIds : undefined
    if (parentId && siblings)
      places.push({ id, parentId, index: siblings.indexOf(id), ...pick(layer, TRANSFORM_FIELDS) })
  }
  return places.sort((a, b) => a.index - b.index)
}

/**
 * Puts layers back in their places. `container`, the layer a command made to hold them, goes once
 * they have left it and before they line up in the stack, where it would shift them.
 */
export function returnToPlaces(graph: SceneGraph, places: readonly Place[], container?: string) {
  for (const place of places) {
    // One that never left its parent waits at the end of it, as those that come back do.
    if (graph.getNode(place.id)?.parentId === place.parentId)
      graph.reorderChild(place.id, place.parentId, Infinity)
    else graph.reparentNode(place.id, place.parentId)
    graph.updateNode(place.id, pick(place, TRANSFORM_FIELDS))
  }
  if (container) graph.deleteNode(container)
  // Lowest first, so everything below a layer is there when it takes its index.
  for (const { id, parentId, index } of places) graph.insertChildAt(id, parentId, index)
}

import type { SceneGraph } from './index'
import type { SceneNode } from './types'

/** The layers inside another, each before those inside it. */
export function layersInside(graph: SceneGraph, parent: SceneNode): SceneNode[] {
  return graph.getChildren(parent.id).flatMap((layer) => [layer, ...layersInside(graph, layer)])
}

export function isInstance({ type }: SceneNode): boolean {
  return type === 'INSTANCE'
}

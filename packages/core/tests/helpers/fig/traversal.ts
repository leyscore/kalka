import type { SceneGraph, SceneNode } from '@kalka/core'

/** The layers of every page, each before those in it, without the pages themselves. */
export function collectAllNodes(graph: SceneGraph): SceneNode[] {
  const withInner = (layer: SceneNode): SceneNode[] => [layer, ...layersIn(layer)]
  const layersIn = ({ id }: SceneNode) => graph.getChildren(id).flatMap(withInner)
  return graph.getPages().flatMap(layersIn)
}

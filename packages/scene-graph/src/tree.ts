import type { SceneGraph } from './index'
import type { SceneNode } from './types'

/**
 * The layers inside another, each before those inside it. `opens` tells which of them to go into,
 * all by default; one that isn't opened is still listed.
 */
export function layersInside(
  graph: Pick<SceneGraph, 'getNode'>,
  parent: SceneNode,
  opens: (layer: SceneNode) => boolean = () => true
): SceneNode[] {
  const found: SceneNode[] = []
  const collect = ({ childIds }: SceneNode): void => {
    for (const id of childIds) {
      const layer = graph.getNode(id)
      if (!layer) continue
      found.push(layer)
      if (opens(layer)) collect(layer)
    }
  }
  collect(parent)
  return found
}

export function parentOf(
  graph: Pick<SceneGraph, 'getNode'>,
  { parentId }: SceneNode
): SceneNode | undefined {
  return parentId ? graph.getNode(parentId) : undefined
}

/** The nearest layer around another that matches, without the layer itself. */
export function closestAround(
  graph: Pick<SceneGraph, 'closest'>,
  { parentId }: SceneNode,
  matches: (layer: SceneNode) => boolean
): SceneNode | undefined {
  return parentId ? graph.closest(parentId, matches) : undefined
}

export function isInstance({ type }: SceneNode): boolean {
  return type === 'INSTANCE'
}

/** The instances that a layer is in, from the nearest to the outermost, without itself. */
export function instancesAround(graph: Pick<SceneGraph, 'closest'>, node: SceneNode): SceneNode[] {
  const instances: SceneNode[] = []
  closestAround(graph, node, (layer) => {
    if (isInstance(layer)) instances.push(layer)
    return false
  })
  return instances
}

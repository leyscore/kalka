import { recordInstanceOverride, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

/**
 * Writes fields of a layer. The instance it is in, if any, notes them as its own changes: the
 * layer would else go back to what the component has.
 */
export function writeLayer(graph: SceneGraph, id: string, changes: Partial<SceneNode>): void {
  graph.updateNode(id, changes)
  recordInstanceOverride(graph, id, Object.keys(changes))
}

import { hasBehaviour, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

/** A component draws what its instances run; it does not run itself. */
const isDefinition = ({ type }: SceneNode) => type === 'COMPONENT' || type === 'COMPONENT_SET'

/**
 * The top-level layers with something to play with in them. A preview mounts each as real
 * components, whole, so that its layout reacts too, and the canvas skips it.
 */
export function playIslandRoots(graph: SceneGraph, pageId: string): string[] {
  const runs = (node: SceneNode): boolean =>
    hasBehaviour(graph, node) || graph.getChildren(node.id).some(runs)
  return graph
    .getChildren(pageId)
    .filter((node) => node.visible && !isDefinition(node) && runs(node))
    .map(({ id }) => id)
}

import { hasBehaviour, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

/** A component draws what its instances run; it does not run itself. */
const isDefinition = ({ type }: SceneNode) => type === 'COMPONENT' || type === 'COMPONENT_SET'

/**
 * The layers a previewing canvas runs as live islands: each top-level layer of the page that
 * holds an instance with a behaviour, so the controls inside it and the layout around them run
 * as real components. The canvas leaves them to the islands.
 */
export function playIslandRoots(graph: SceneGraph, pageId: string): string[] {
  const runs = (node: SceneNode): boolean =>
    hasBehaviour(graph, node) || graph.getChildren(node.id).some(runs)
  return graph
    .getChildren(pageId)
    .filter((node) => node.visible && !isDefinition(node) && runs(node))
    .map(({ id }) => id)
}

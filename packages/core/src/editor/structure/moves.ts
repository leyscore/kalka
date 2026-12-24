import { createsComponentCycle, isInCounterpart, type SceneGraph } from '@kalka/scene-graph'

/**
 * Whether a layer may move under a parent, as in Figma: sections only go into pages and other
 * sections, and a component may not end up inside itself, nor a layer in its phone version.
 */
export function canMoveInto(graph: SceneGraph, nodeId: string, parentId: string): boolean {
  const node = graph.getNode(nodeId)
  if (node?.parentId === parentId) return true
  const parent = graph.getNode(parentId)
  if (node?.type === 'SECTION' && parent && parent.type !== 'CANVAS' && parent.type !== 'SECTION')
    return false
  return (
    !createsComponentCycle(graph, nodeId, parentId) && !isInCounterpart(graph, nodeId, parentId)
  )
}

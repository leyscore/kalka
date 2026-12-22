import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

/**
 * Recreates an imported subtree in the document, under `parentId`. The imported graph is dropped
 * once written, so its values move to the document as they are, without a copy.
 */
export function copySubtree(
  from: SceneGraph,
  node: SceneNode,
  to: SceneGraph,
  parentId: string
): SceneNode {
  const { id: _id, childIds, parentId: _parentId, ...props } = node
  const created = to.createNode(node.type, parentId, { ...props, childIds: [] })
  for (const childId of childIds) {
    const child = from.getNode(childId)
    if (child) copySubtree(from, child, to, created.id)
  }
  return created
}

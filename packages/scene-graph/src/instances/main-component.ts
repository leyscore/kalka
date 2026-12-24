import type { SceneGraph } from '../index'
import type { SceneNode } from '../types'

/**
 * The component that an instance shows. Its `componentId` may not say: inside another instance, a
 * layer points at the one it copies, which is itself an instance.
 */
export function instanceMainComponent(
  graph: SceneGraph,
  { componentId }: SceneNode
): SceneNode | undefined {
  const passed = new Set<string>()
  // Broken files can hold instances that point at each other.
  for (let id = componentId; id && !passed.has(id);) {
    passed.add(id)
    const target = graph.getNode(id)
    if (target?.type !== 'INSTANCE') return target?.type === 'COMPONENT' ? target : undefined
    id = target.componentId
  }
  return undefined
}

/**
 * The component a component layer stands for. An instance holds a copy of each component inside
 * its own component; what is made from the copy shows the original, as the copy itself does.
 */
export function componentDefinition(graph: SceneGraph, id: string): SceneNode | undefined {
  const seen = new Set<string>()
  let current = graph.getNode(id)
  while (current?.componentId && current.type === 'COMPONENT' && !seen.has(current.id)) {
    seen.add(current.id)
    const original = graph.getNode(current.componentId)
    if (original?.type !== 'COMPONENT' || !isInsideInstance(graph, current)) break
    current = original
  }
  return current?.type === 'COMPONENT' ? current : undefined
}

function isInsideInstance(graph: SceneGraph, node: SceneNode): boolean {
  let parent = node.parentId ? graph.getNode(node.parentId) : undefined
  while (parent && parent.type !== 'INSTANCE')
    parent = parent.parentId ? graph.getNode(parent.parentId) : undefined
  return parent !== undefined
}

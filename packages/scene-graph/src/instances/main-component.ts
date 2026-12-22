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

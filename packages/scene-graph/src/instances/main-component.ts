import type { SceneGraph } from '../index'
import type { SceneNode } from '../types'

/**
 * The main component an instance shows. An instance nested in another instance points at the
 * instance it was cloned from, so follow those links to the component.
 */
export function instanceMainComponent(
  graph: SceneGraph,
  instance: SceneNode
): SceneNode | undefined {
  const seen = new Set<string>()
  let current = instance.componentId ? graph.getNode(instance.componentId) : undefined
  while (current?.type === 'INSTANCE' && current.componentId && !seen.has(current.id)) {
    seen.add(current.id)
    current = graph.getNode(current.componentId)
  }
  return current?.type === 'COMPONENT' ? current : undefined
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

import type { SceneGraph } from '@kalka/scene-graph'

/**
 * The copies that follow a copy of what they showed. A layer inside an instance shows one of the
 * instance's component, so it follows only where the instance does: copied along with some layers
 * of its component, but not the component itself, an instance goes on showing the original.
 */
export function followingCopies(graph: SceneGraph, made: ReadonlyMap<string, string>): Set<string> {
  const copies = new Set(made.values())
  const following = new Set<string>()
  // A layer comes after those around it, so its instance is decided by then.
  for (const id of copies) {
    const layer = graph.getNode(id)
    const shown = graph.getNode(made.get(layer?.componentId ?? '') ?? '')
    if (!layer || !shown) continue
    const around = layer.parentId
      ? graph.closest(layer.parentId, ({ type }) => type === 'INSTANCE')
      : undefined
    const isMain = layer.type === 'INSTANCE' && shown.type === 'COMPONENT'
    if (isMain || !around || !copies.has(around.id) || following.has(around.id)) following.add(id)
  }
  return following
}

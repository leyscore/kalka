import type { SceneGraph } from '@kalka/scene-graph'

/** The top-level layer that holds `id`, or is it: a child of a page. Null for a page itself. */
function topLayerOf(graph: SceneGraph, id: string): string | null {
  let node = graph.getNode(id)
  // At most as many steps as there are layers, so a parent cycle in bad data cannot hang it.
  for (let steps = 0; node?.parentId && steps < graph.nodes.size; steps++) {
    const parent = graph.getNode(node.parentId)
    if (parent?.type === 'CANVAS') return node.id
    node = parent
  }
  return null
}

/**
 * Follows what a call adds or changes and gives the top-level layers that hold it, artboards as
 * a rule, so what runs after the call reads those rather than every layer of the page: fonts
 * for one new screen on a page of a hundred thousand layers took as long as the page is big.
 */
export function touchedTopLayers(graph: SceneGraph): { stop: () => string[]; dispose: () => void } {
  const ids = new Set<string>()
  const unobserve = graph.observeNodeChanges({
    created: (node) => ids.add(node.id),
    before: (node) => ids.add(node.id)
  })
  return {
    dispose: unobserve,
    stop() {
      unobserve()
      const tops = new Set<string>()
      for (const id of ids) {
        const top = topLayerOf(graph, id)
        if (top) tops.add(top)
      }
      return [...tops]
    }
  }
}

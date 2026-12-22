import type { SceneGraph } from '../'
import { sourceLayerId } from '../instance-overrides'
import type { SceneNode } from '../types'

/**
 * Goes through an instance and its component together, and calls `visit` with each layer of the
 * component and its copy, for as long as it returns true to look inside them. When a layer has two
 * copies, the last one counts, or with `strict` it throws.
 */
export function walkInstanceSources(
  graph: SceneGraph,
  instance: SceneNode,
  visit: (source: SceneNode, copy: SceneNode) => boolean,
  strict = false
): void {
  const component =
    instance.type === 'INSTANCE' && instance.componentId
      ? graph.getNode(instance.componentId)
      : undefined
  const pairs: Array<[source: SceneNode, copy: SceneNode]> = component
    ? [[component, instance]]
    : []
  // The next pair is the last one, so what is inside a pair comes before what is beside it.
  for (let pair = pairs.pop(); pair; pair = pairs.pop()) {
    const [source, copy] = pair
    if (copy !== instance && !visit(source, copy)) continue
    const copies = new Map<string, SceneNode>()
    for (const layer of graph.getChildren(copy.id)) {
      const sourceId = sourceLayerId(instance, layer)
      if (!sourceId) continue
      if (strict && copies.has(sourceId)) {
        throw new Error(`Ambiguous component-property target ${sourceId}`)
      }
      copies.set(sourceId, layer)
    }
    for (const layer of graph.getChildren(source.id).toReversed()) {
      const itsCopy = copies.get(layer.id)
      if (itsCopy) pairs.push([layer, itsCopy])
    }
  }
}

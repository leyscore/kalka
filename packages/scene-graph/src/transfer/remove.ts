import type { SceneGraph } from '../index'
import { variableValueReferences } from '../variables/unsupported'
import { takeOut } from './apply'
import { referencedIds } from './layers'
import type { GraphTransferPlan } from './plan'

/**
 * Undoes a transfer, unless something else in the document has come to need what it brought. Its
 * images stay, since other layers can show them.
 */
export function removeGraphTransfer(graph: SceneGraph, plan: GraphTransferPlan): void {
  const layers = new Set(plan.nodes.map(({ id }) => id))
  const variables = new Set(plan.variables.map(({ id }) => id))
  const brought = new Set([...layers, ...variables, ...plan.collections.map(({ id }) => id)])

  graph.forEachNode((layer) => {
    if (layers.has(layer.id)) {
      if (layer.childIds.some((id) => !layers.has(id)))
        throw new Error('Transferred node has non-owned children')
      return
    }
    for (const id of referencedIds(layer))
      if (brought.has(id)) throw new Error(`Transferred content is referenced by ${layer.id}`)
  })
  for (const { id, valuesByMode } of graph.variables.values()) {
    if (variables.has(id)) continue
    const aliases = Object.values(valuesByMode).flatMap(variableValueReferences)
    if (aliases.some((alias) => brought.has(alias)))
      throw new Error('Transferred variable has external aliases')
  }
  graph.withBufferedEvents(() => takeOut(graph, plan))
}

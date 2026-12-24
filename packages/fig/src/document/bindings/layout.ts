import {
  numericVariableBindingScales,
  resolvedNumericBindingUpdate
} from '#fig/node-change/variable/bindings'

import { forEachInstanceOverride, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

const SIZES = new Set(['width', 'height'])

/** The sizes that instances set on themselves and on layers in them, as `id/field`. */
function claimedSizes(layers: readonly SceneNode[]): ReadonlySet<string> {
  const claimed = new Set<string>()
  for (const { id: ownerId, type, instanceOverrides } of layers)
    if (type === 'INSTANCE')
      forEachInstanceOverride(instanceOverrides, (id, field) => {
        if (SIZES.has(field)) claimed.add(`${id || ownerId}/${field}`)
      })
  return claimed
}

/**
 * Gives layers the numbers that variables have for them, once the modes around them are known.
 * A size that Figma saved for a layer, or that an instance set, stays. An instance is loaded with
 * all in it, so whatever sets a size of these layers is one of them.
 */
export function applyDocumentLayoutBindings(
  graph: SceneGraph,
  savedSizeNodes: ReadonlySet<string>,
  layers: readonly SceneNode[],
  layoutScales: ReadonlyMap<string, number> = new Map()
): void {
  const claimed = claimedSizes(layers)
  for (const layer of layers) {
    const { id, boundVariables } = layer
    const variableBindingScales = numericVariableBindingScales(
      boundVariables,
      layoutScales.get(id) ?? 1,
      layer.variableBindingScales
    )
    graph.updateNode(id, { variableBindingScales })
    for (const [field, variableId] of Object.entries(boundVariables)) {
      const isSettled = SIZES.has(field) && savedSizeNodes.has(id)
      if (isSettled || claimed.has(`${id}/${field}`)) continue
      const value = graph.resolveVariableForNode(id, variableId)
      if (typeof value !== 'number') continue
      // Opacity is resolved as a fraction already.
      const scale = field === 'opacity' ? 1 : (variableBindingScales[field] ?? 1)
      const changes = resolvedNumericBindingUpdate(field, value * scale)
      if (changes) graph.updateNode(id, changes)
    }
  }
}

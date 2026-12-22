import type { SceneGraphToDesignOptions } from '#dom-css/export/projection'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { variantConditions } from './conditions'
import { projectVariant } from './layers'
import { variantRules, type ConditionalVariant } from './rules'
import { allElements, layersByKey, mergeVariant, stateElement } from './tree'
import type { StateElement, StateStyles } from './types'

/** The variants of a set. A component outside any set, tabs for instance, is its only one. */
export function ownerVariants(graph: SceneGraph, owner: SceneNode): SceneNode[] {
  const candidates = owner.type === 'COMPONENT' ? [owner] : graph.getChildren(owner.id)
  return candidates.filter(({ type }) => type === 'COMPONENT')
}

/**
 * Folds the variants of a component set into one tree of elements. Each element has the look it
 * has at rest and rules for what other variants change; one missing from some variants is hidden
 * there. Null when no variant is the one at rest, which leaves nothing to start from.
 */
export function stateStyles(
  graph: SceneGraph,
  set: SceneNode,
  options: Pick<SceneGraphToDesignOptions, 'vectorElement'> = {}
): StateStyles | null {
  const conditionsOf = variantConditions(graph, set)
  const variants = ownerVariants(graph, set).flatMap((variant) => {
    const conditions = variant.visible ? conditionsOf(variant) : null
    const layer = conditions && projectVariant(graph, variant, options)
    return layer ? [{ id: variant.id, conditions, layer }] : []
  })
  const rest = variants.find(({ conditions }) => conditions.length === 0)
  if (!rest) return null

  const root = stateElement(rest.layer)
  const hidden = new Set<StateElement>()
  const others: ConditionalVariant[] = []
  for (const variant of variants) {
    if (variant === rest) continue
    mergeVariant(root, variant.layer, hidden)
    others.push({ conditions: variant.conditions, layers: layersByKey(variant.layer) })
  }
  for (const element of allElements(root))
    element.rules = variantRules(element, others, hidden.has(element))
  return { name: set.name, restId: rest.id, root }
}

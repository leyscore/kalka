import { reconcileVariableBindings, type BindingScope, type SceneGraph } from '@kalka/scene-graph'

import { computeLayout } from '#core/layout'

import { createLayoutRunner } from './mutations'

/**
 * Applies the variables that changed to the layers bound to them, then runs layout there. This
 * follows from an edit that undo already has, so it records nothing.
 */
export function reconcileVariableLayouts(graph: SceneGraph, scope: BindingScope): string[] {
  const { runLayoutForNode } = createLayoutRunner(() => graph)
  const changed = reconcileVariableBindings(graph, scope)
  for (const id of changed) {
    // `runLayoutForNode` would trust the size a file saved for an instance, so it is computed
    // first.
    computeLayout(graph, id)
    runLayoutForNode(id)
  }
  return changed
}

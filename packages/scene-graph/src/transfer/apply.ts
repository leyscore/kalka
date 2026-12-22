import type { SceneGraph } from '../index'
import { checkGraphTransfer } from './check'
import type { GraphTransferPlan } from './plan'

/** Takes a plan's layers, variables and collections out of a document. */
export function takeOut(graph: SceneGraph, plan: GraphTransferPlan): void {
  // From the last to the first, a layer goes before the one that holds it.
  for (const { id } of plan.nodes.toReversed()) if (graph.hasNode(id)) graph.deleteNode(id)
  for (const { id } of plan.variables) graph.variables.delete(id)
  for (const { id } of plan.collections) {
    graph.variableCollections.delete(id)
    graph.activeMode.delete(id)
  }
}

/**
 * Carries out a plan. If that fails, the document is as it was. An observer that throws once
 * everything is in the document doesn't undo it.
 */
export function applyGraphTransfer(target: SceneGraph, input: GraphTransferPlan): void {
  // The document keeps what it is given, and the plan can be used again to redo the transfer.
  const plan = structuredClone(input)
  checkGraphTransfer(target, plan)
  const newImages = [...plan.images].filter(([hash]) => !target.images.has(hash))
  target.withBufferedEvents(() => {
    try {
      plan.collections.forEach((collection) => target.addCollection(collection))
      plan.variables.forEach((variable) => target.addVariable(variable))
      plan.activeModes.forEach((mode, collection) => target.activeMode.set(collection, mode))
      for (const [hash, bytes] of newImages) target.images.set(hash, bytes)
      for (const { id, type, parentId, props } of plan.nodes)
        target.createNodeWithId(id, type, parentId, { ...props, childIds: [] })
    } catch (error) {
      takeOut(target, plan)
      for (const [hash] of newImages) target.images.delete(hash)
      throw error
    }
  })
}

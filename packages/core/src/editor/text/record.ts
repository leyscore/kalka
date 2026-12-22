import {
  cloneInstanceOverrideState,
  setInstanceOverride,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { applyBoundTextEdit } from '#core/editor/components/authoring/text-edit'
import { readLayers } from '#core/editor/history/layer-states'
import type { EditorContext } from '#core/editor/types'

import { followedTextName } from './session'

/** The instances a layer is in, innermost first. */
function enclosingInstances(graph: SceneGraph, id: string): string[] {
  const instances: string[] = []
  let parentId = graph.getNode(id)?.parentId
  while (parentId) {
    const parent = graph.getNode(parentId)
    if (parent?.type === 'INSTANCE') instances.push(parent.id)
    parentId = parent?.parentId
  }
  return instances
}

const overridesOf = (graph: SceneGraph, instances: readonly string[]) =>
  readLayers(graph, instances, (layer) => cloneInstanceOverrideState(layer.instanceOverrides))

interface TextEditRecord {
  before: Partial<SceneNode> & Pick<SceneNode, 'text'>
  after: Partial<SceneNode> & Pick<SceneNode, 'text'>
  /** What undo and redo do once they have written one side. */
  written?: () => void
}

/**
 * Records a text edit the layer already holds as one undo step. A new text also becomes an
 * override of the instances the layer is in, the name of a layer that follows its text, and the
 * value of the property that drives it.
 */
export function recordTextEdit(
  ctx: EditorContext,
  layer: SceneNode,
  { before, after, written }: TextEditRecord
) {
  const { id } = layer
  const retyped = before.text !== after.text
  const instances = enclosingInstances(ctx.graph, id)
  const overridesBefore = overridesOf(ctx.graph, instances)

  const name = followedTextName(layer, before.text, after.text)
  const undone = name === null ? before : { ...before, name: layer.name }
  const done = name === null ? after : { ...after, name }
  if (name !== null) ctx.graph.updateNode(id, { name })

  if (retyped) {
    for (const [instance, instanceOverrides] of overridesOf(ctx.graph, instances)) {
      setInstanceOverride(instanceOverrides, instance, id, 'text', after.text)
      ctx.graph.updateNode(instance, { instanceOverrides })
    }
  }
  const overridesAfter = overridesOf(ctx.graph, instances)

  const write = (fields: Partial<SceneNode>, overrides: typeof overridesBefore) => () => {
    ctx.graph.updateNode(id, fields)
    for (const [instance, state] of overrides)
      ctx.graph.updateNode(instance, { instanceOverrides: cloneInstanceOverrideState(state) })
    written?.()
  }
  ctx.undo.runBatch('Edit text', () => {
    ctx.undo.push({
      label: 'Edit text',
      forward: write(done, overridesAfter),
      inverse: write(undone, overridesBefore)
    })
    if (retyped) applyBoundTextEdit(ctx, id, after.text)
  })
}

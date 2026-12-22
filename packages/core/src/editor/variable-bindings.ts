import { pick, uniqBy } from 'es-toolkit'

import {
  cloneInstanceOverrideState,
  findInstanceAncestor,
  isNumericVariableBindingField,
  variableBindingOwner,
  type SceneNode
} from '@kalka/scene-graph'

import { reconcileVariableLayouts } from '#core/layout/variables'

import type { EditorContext } from './types'
import { loadBoundFontFamilies } from './variable-fonts'

/**
 * What a binding at `path` writes on its layer: the field it resolves into, such as `fills` for
 * `fills/0/color`, and a numeric field bound whole.
 */
function fieldsWrittenAt(node: SceneNode, path: string): Partial<SceneNode> {
  const field = path.split('/')[0]
  const written = isNumericVariableBindingField(path) ? [field, path] : [field]
  return structuredClone(pick(node, written as (keyof SceneNode)[]))
}

/** The entries of a record whose key and value pass. */
const entriesWhere = <Value>(
  record: Record<string, Value>,
  keep: (key: string, value: Value) => boolean
) => Object.fromEntries(Object.entries(record).filter(([key, value]) => keep(key, value)))

export function createVariableBindingActions(ctx: EditorContext) {
  /** A change of bindings reaches only the layer they are on and the layers inside it. */
  function settle(nodeId: string) {
    loadBoundFontFamilies(ctx, reconcileVariableLayouts(ctx.graph, { subtrees: [nodeId] }))
    ctx.requestRender()
  }

  /** The way back to a layer's bindings as they are now, and to what they gave it at `path`. */
  function returnTo(node: SceneNode, path: string): () => void {
    const { id } = node
    const fields = fieldsWrittenAt(node, path)
    const { boundVariables, variableBindingScales } = structuredClone(
      pick(node, ['boundVariables', 'variableBindingScales'])
    )
    const instances = uniqBy(
      [variableBindingOwner(ctx.graph, node), findInstanceAncestor(ctx.graph, id) ?? node],
      (owner) => owner.id
    ).map((owner) => ({
      id: owner.id,
      overrides: cloneInstanceOverrideState(owner.instanceOverrides)
    }))
    return () => {
      const { graph } = ctx
      for (const { id: ownerId, overrides } of instances)
        graph.updateNode(ownerId, { instanceOverrides: cloneInstanceOverrideState(overrides) })
      // A variable deleted since cannot come back with the binding.
      const alive = entriesWhere(boundVariables, (_, variableId) => graph.variables.has(variableId))
      graph.updateNode(id, {
        ...structuredClone(fields),
        boundVariables: alive,
        variableBindingScales: entriesWhere(variableBindingScales, (field) => field in alive)
      })
      settle(id)
    }
  }

  function change(label: string, nodeId: string, path: string, write: () => void) {
    const node = ctx.graph.getNode(nodeId)
    if (!node) return
    const inverse = returnTo(node, path)
    const apply = () => {
      write()
      settle(nodeId)
    }
    apply()
    const forward = () => {
      try {
        apply()
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        console.warn('Redo variable binding failed:', reason)
      }
    }
    ctx.undo.push({ label, forward, inverse })
  }

  const bindVariable = (nodeId: string, path: string, variableId: string) =>
    change('Bind variable', nodeId, path, () => ctx.graph.bindVariable(nodeId, path, variableId))

  function unbindVariable(nodeId: string, path: string) {
    const bound = ctx.graph.getNode(nodeId)?.boundVariables ?? {}
    if (path in bound)
      change('Unbind variable', nodeId, path, () => ctx.graph.unbindVariable(nodeId, path))
  }

  return { bindVariable, unbindVariable }
}

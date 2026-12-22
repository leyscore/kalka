import type { Editor } from '@kalka/core/editor'
import type { VariableValue } from '@kalka/scene-graph'

import type { BindingTarget } from '#vue/controls/binding-provider/types'

/**
 * A variable's value for a target's layer, its aliases followed. Nothing when the layer's mode has
 * no value or the aliases go round in a circle; a value of another mode never stands in.
 */
export function resolveEffectiveBindingValue(
  editor: Editor,
  variableId: string,
  { nodeId }: BindingTarget
): VariableValue | undefined {
  const followed = new Set<string>()
  let id = variableId
  while (!followed.has(id)) {
    followed.add(id)
    const variable = editor.getVariable(id)
    if (!variable || !editor.getCollection(variable.collectionId)) return undefined
    const mode = editor.graph.getNodeVariableModeId(nodeId, variable.collectionId)
    const value = Object.hasOwn(variable.valuesByMode, mode)
      ? variable.valuesByMode[mode]
      : undefined
    if (!value || typeof value !== 'object' || !('aliasId' in value)) return value
    id = value.aliasId
  }
  return undefined
}

import type { Editor } from '@kalka/core/editor'
import type { Color } from '@kalka/scene-graph'

import type { BindingTarget, BindingValueEdit } from '#vue/controls/binding-provider/types'

/**
 * Starts an edit of the variable a target is bound to, in its layer's mode. An alias is replaced
 * there rather than followed, so the variable it points to keeps its value for everyone else.
 */
export function prepareModeEdit<V extends number | Color>(
  editor: Editor,
  variableId: string,
  { nodeId }: BindingTarget,
  resolve: () => V | undefined
): BindingValueEdit<V> | undefined {
  const { collectionId, valuesByMode } = editor.getVariable(variableId) ?? {}
  if (!collectionId || !valuesByMode) return undefined
  const mode = editor.graph.getNodeVariableModeId(nodeId, collectionId)
  const value = resolve()
  if (value === undefined || !Object.hasOwn(valuesByMode, mode)) return undefined

  // Copies both ways: the variable keeps what it is given, and the caller may change its own.
  const before = structuredClone(valuesByMode[mode])
  const write = (next: V | typeof before) =>
    editor.updateVariableValue(variableId, mode, structuredClone(next))
  return {
    key: JSON.stringify([variableId, mode]),
    value: structuredClone(value),
    set: write,
    restore: () => write(before)
  }
}

import type { Variable, VariableType, VariableValue } from '@kalka/scene-graph'

/** A variable of a collection with one mode, for the examples. */
export function exampleVariable(
  type: VariableType,
  id: string,
  name: string,
  value: VariableValue
): Variable {
  const shared = { collectionId: 'example', hiddenFromPublishing: false, description: '' }
  return { ...shared, type, id, name, valuesByMode: { default: value } }
}

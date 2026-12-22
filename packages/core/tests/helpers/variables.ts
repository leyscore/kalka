import type { Editor } from '@kalka/core/editor'
import type { VariableType, VariableValue } from '@kalka/scene-graph'

function typeOf(value: VariableValue): VariableType {
  if (typeof value === 'number') return 'FLOAT'
  if (typeof value === 'boolean') return 'BOOLEAN'
  return typeof value === 'string' ? 'STRING' : 'COLOR'
}

/**
 * Adds a collection with these modes, the first the default, and variables that have one value
 * for each. Everything goes by its name: that is also its id.
 */
export function addVariables(
  { graph }: Pick<Editor, 'graph'>,
  collectionId: string,
  modes: string[],
  variables: Record<string, VariableValue[]>
): void {
  graph.addCollection({
    id: collectionId,
    name: collectionId,
    modes: modes.map((name) => ({ modeId: name, name })),
    defaultModeId: modes[0],
    variableIds: []
  })
  for (const [id, values] of Object.entries(variables))
    graph.addVariable({
      id,
      name: id,
      collectionId,
      type: typeOf(values[0]),
      valuesByMode: Object.fromEntries(modes.map((mode, index) => [mode, values[index]])),
      description: '',
      hiddenFromPublishing: false
    })
}

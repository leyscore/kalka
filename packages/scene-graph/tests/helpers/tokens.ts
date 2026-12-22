import type { Color, SceneGraph, VariableValue } from '@kalka/scene-graph'

export const TOKENS = 'tokens'

export const RED: Color = { r: 1, g: 0, b: 0, a: 1 }
export const BLUE: Color = { r: 0, g: 0, b: 1, a: 1 }

/**
 * A collection of variables whose ids are their names. Each has one value for every mode, in
 * order, and those that stand for another variable stand for a color.
 */
export function addTokens(
  graph: SceneGraph,
  variables: Record<string, VariableValue[]>,
  modes = ['light']
): void {
  graph.addCollection({
    id: TOKENS,
    name: 'Tokens',
    modes: modes.map((modeId) => ({ modeId, name: modeId })),
    defaultModeId: modes[0],
    variableIds: []
  })
  for (const [id, values] of Object.entries(variables)) {
    graph.addVariable({
      id,
      name: id,
      type: values.some((value) => typeof value === 'number') ? 'FLOAT' : 'COLOR',
      collectionId: TOKENS,
      valuesByMode: Object.fromEntries(values.map((value, index) => [modes[index], value])),
      description: '',
      hiddenFromPublishing: false
    })
  }
}

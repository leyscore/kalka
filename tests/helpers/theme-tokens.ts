import { SceneGraph, type Variable, type VariableValue } from '@kalka/scene-graph'

export type TokenSpec = [name: string, type: Variable['type'], value: VariableValue]

/** A document with one collection, `Theme`, of one mode, `base`; a token's name is also its id. */
export function themeWith(...specs: TokenSpec[]) {
  const graph = new SceneGraph()
  const theme = {
    id: 'theme',
    name: 'Theme',
    modes: [{ modeId: 'base', name: 'Base' }],
    defaultModeId: 'base',
    variableIds: []
  }
  graph.addCollection(theme)
  const tokens = specs.map(([name, type, value]) => token(name, type, value))
  for (const variable of tokens) graph.addVariable(variable)
  return { graph, theme, tokens }
}

export function token(name: string, type: Variable['type'], value: VariableValue): Variable {
  return {
    id: name,
    name,
    type,
    collectionId: 'theme',
    valuesByMode: { base: value },
    description: '',
    hiddenFromPublishing: false
  }
}

export const RED = { r: 1, g: 0, b: 0, a: 1 }
export const BLUE = { r: 0, g: 0, b: 1, a: 1 }

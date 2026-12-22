import { solid } from '#dom-css-tests/drawing'

import {
  SceneGraph,
  type SceneNode,
  type Variable,
  type VariableAlias,
  type VariableValue
} from '@kalka/scene-graph'

export const COLOR = {
  blue500: { r: 0.23, g: 0.51, b: 0.96, a: 1 },
  blue300: { r: 0.58, g: 0.77, b: 0.99, a: 1 },
  white: { r: 1, g: 1, b: 1, a: 1 },
  ink: { r: 0.07, g: 0.09, b: 0.15, a: 1 }
}

export const alias = (aliasId: string): VariableAlias => ({ aliasId })

/** A variable: its name, its value in each mode of the collection, and what else it says. */
export type Token = [name: string, values: VariableValue[], more?: Partial<Variable>]

/** The name of a mode, with the CSS condition that it applies in if it has one. */
export type Mode = string | [name: string, condition: string]

function typeOf(value: VariableValue): Variable['type'] {
  if (typeof value === 'number') return 'FLOAT'
  if (typeof value === 'string') return 'STRING'
  return typeof value === 'boolean' ? 'BOOLEAN' : 'COLOR'
}

/** Adds a collection with its modes, by id, the first being its default, and its variables. */
export function addTokens(
  graph: SceneGraph,
  name: string,
  modes: Record<string, Mode>,
  tokens: Record<string, Token>
): void {
  const collectionId = name.toLowerCase()
  const modeIds = Object.keys(modes)
  graph.addCollection({
    id: collectionId,
    name,
    modes: Object.entries(modes).map(([modeId, mode]) =>
      typeof mode === 'string'
        ? { modeId, name: mode }
        : { modeId, name: mode[0], condition: mode[1] }
    ),
    defaultModeId: modeIds[0],
    variableIds: []
  })
  for (const [id, [tokenName, values, more]] of Object.entries(tokens))
    graph.addVariable({
      id,
      name: tokenName,
      type: typeOf(values[0]),
      collectionId,
      valuesByMode: Object.fromEntries(modeIds.map((modeId, index) => [modeId, values[index]])),
      description: '',
      hiddenFromPublishing: false,
      ...more
    })
}

/** Blues, a color that takes another of them by theme, and two numbers, of which one has no unit. */
export function designSystem(): SceneGraph {
  const graph = new SceneGraph()
  addTokens(
    graph,
    'Primitives',
    { base: 'Base' },
    { 'blue-500': ['Blue/500', [COLOR.blue500]], 'blue-300': ['Blue/300', [COLOR.blue300]] }
  )
  addTokens(
    graph,
    'Theme',
    {
      light: 'Light',
      dark: 'Dark',
      contrast: ['Contrast', '@media (prefers-contrast: more)']
    },
    { primary: ['Primary', [alias('blue-500'), alias('blue-300'), alias('blue-300')]] }
  )
  addTokens(
    graph,
    'Space',
    { one: 'One' },
    {
      gutter: ['Gutter', [24], { scopes: ['GAP'] }],
      count: ['Count', [24], { unit: 'none' }]
    }
  )
  return graph
}

/** The fields of a card with the primary color and the gutter around it, `drawn` as the color. */
export function cardFields(drawn = COLOR.blue500): Partial<SceneNode> {
  const sides = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const
  return {
    width: 100,
    height: 50,
    layoutMode: 'VERTICAL',
    fills: [solid(drawn.r, drawn.g, drawn.b)],
    ...Object.fromEntries(sides.map((side) => [side, 24])),
    boundVariables: {
      'fills/0/color': 'primary',
      ...Object.fromEntries(sides.map((side) => [side, 'gutter']))
    }
  }
}

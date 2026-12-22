import { mapValues } from 'es-toolkit/object'

import { defineVars } from '@kalka/design-jsx'
import type { SceneGraph, Variable } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'

type Value = Variable['valuesByMode'][string]
/** The id and name of a variable, then its value in each mode. */
type Entry = readonly [id: string, name: string, ...values: Value[]]

export const color = (hex: string): Value => parseColor(hex)
const rgb = (r: number, g: number, b: number): Value => ({ r, g, b, a: 1 })
const alias = (aliasId: string): Value => ({ aliasId })

/** Adds a collection with its variables, and returns what layers refer to them with. */
export function addVariables<Entries extends Record<string, Entry>>(
  graph: SceneGraph,
  collectionId: string,
  name: string,
  modes: Record<string, string>,
  type: Variable['type'],
  entries: Entries
) {
  const modeIds = Object.keys(modes)
  graph.addCollection({
    id: collectionId,
    name,
    modes: Object.entries(modes).map(([modeId, mode]) => ({ modeId, name: mode })),
    defaultModeId: modeIds[0],
    variableIds: []
  })
  for (const [id, variable, ...values] of Object.values(entries))
    graph.addVariable({
      id,
      name: variable,
      type,
      collectionId,
      valuesByMode: Object.fromEntries(modeIds.map((modeId, index) => [modeId, values[index]])),
      description: '',
      hiddenFromPublishing: false
    })
  return defineVars(mapValues(entries, ([id]) => id) as { [Key in keyof Entries]: string })
}

/** A library as a product has one: raw colors, what they are for, and sizes in two densities. */
export function addDemoVariables(graph: SceneGraph): void {
  const lightAndDark = { light: 'Light', dark: 'Dark' }
  addVariables(graph, 'col-primitives', 'Primitives', lightAndDark, 'COLOR', {
    white: ['var-white', 'White', rgb(1, 1, 1), rgb(0.12, 0.12, 0.13)],
    black: ['var-black', 'Black', rgb(0, 0, 0), rgb(1, 1, 1)],
    gray50: ['var-gray-50', 'Gray/50', rgb(0.98, 0.98, 0.98), rgb(0.1, 0.1, 0.11)],
    gray100: ['var-gray-100', 'Gray/100', rgb(0.96, 0.96, 0.97), rgb(0.14, 0.14, 0.16)],
    gray200: ['var-gray-200', 'Gray/200', rgb(0.9, 0.9, 0.92), rgb(0.22, 0.22, 0.24)],
    gray500: ['var-gray-500', 'Gray/500', rgb(0.55, 0.55, 0.58), rgb(0.65, 0.65, 0.68)],
    blue: ['var-blue', 'Blue', rgb(0.23, 0.51, 0.96), rgb(0.33, 0.61, 1)],
    green: ['var-green', 'Green', rgb(0.13, 0.77, 0.42), rgb(0.23, 0.87, 0.52)],
    red: ['var-red', 'Red', rgb(0.91, 0.22, 0.22), rgb(1, 0.32, 0.32)]
  })
  addVariables(graph, 'col-semantic', 'Semantic', { default: 'Default' }, 'COLOR', {
    background: ['var-bg', 'Background', alias('var-white')],
    backgroundSecondary: ['var-bg-secondary', 'Background/Secondary', alias('var-gray-50')],
    text: ['var-text-primary', 'Text/Primary', alias('var-black')],
    textSecondary: ['var-text-secondary', 'Text/Secondary', alias('var-gray-500')],
    border: ['var-border', 'Border', alias('var-gray-200')],
    accent: ['var-accent', 'Accent', alias('var-blue')],
    success: ['var-success', 'Success', alias('var-green')],
    error: ['var-error', 'Error', alias('var-red')]
  })
  const densities = { default: 'Default', compact: 'Compact' }
  addVariables(graph, 'col-spacing', 'Spacing', densities, 'FLOAT', {
    spaceXS: ['var-space-xs', 'Space/XS', 4, 2],
    spaceSM: ['var-space-sm', 'Space/SM', 8, 4],
    spaceMD: ['var-space-md', 'Space/MD', 16, 12],
    spaceLG: ['var-space-lg', 'Space/LG', 24, 16],
    spaceXL: ['var-space-xl', 'Space/XL', 32, 24],
    radiusSM: ['var-radius-sm', 'Radius/SM', 4, 2],
    radiusMD: ['var-radius-md', 'Radius/MD', 8, 6],
    radiusLG: ['var-radius-lg', 'Radius/LG', 16, 12]
  })
}

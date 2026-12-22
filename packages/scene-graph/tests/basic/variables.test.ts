import { describe, expect, test } from 'bun:test'

import { type Fill, SceneGraph } from '@kalka/scene-graph'

import { box, frame, stage } from '../helpers/stage'
import { addTokens, BLUE, RED, TOKENS } from '../helpers/tokens'

const FILL = 'fills/0/color'

const THEME = ['light', 'dark']

function tokens(
  ...args: Parameters<typeof addTokens> extends [unknown, ...infer Rest] ? Rest : []
) {
  const graph = new SceneGraph()
  addTokens(graph, ...args)
  return graph
}

describe('the value of a variable', () => {
  test('is the one it has, or that of the variable it stands for', () => {
    const graph = tokens({ space: [16], blue: [BLUE], primary: [{ aliasId: 'blue' }] })
    expect(graph.resolveNumberVariable('space')).toBe(16)
    expect(graph.resolveColorVariable('blue')).toEqual(BLUE)
    expect(graph.resolveColorVariable('primary')).toEqual(BLUE)
  })

  test('is missing if it only stands for itself, through others', () => {
    const graph = tokens({ a: [{ aliasId: 'b' }], b: [{ aliasId: 'a' }] })
    expect(graph.resolveColorVariable('a')).toBeUndefined()
  })

  test('is that of the mode in use, or of the default mode if it has none there', () => {
    const graph = tokens({ both: [RED, BLUE], light: [RED] }, THEME)
    const values = () => ['both', 'light'].map((id) => graph.resolveColorVariable(id))
    expect(values()).toEqual([RED, RED])
    graph.setActiveMode(TOKENS, 'dark')
    expect(values()).toEqual([BLUE, RED])
  })

  test('is read in the mode that is asked for, through the variable it stands for', () => {
    const alias = { aliasId: 'base' }
    const graph = tokens({ base: [RED, BLUE], alias: [alias, alias] }, THEME)
    expect(graph.resolveVariable('alias', 'dark')).toEqual(BLUE)
  })

  test('is that of the mode set on the layer, or on the nearest layer around it', () => {
    const inMode = (mode: string) => ({ variableModes: { [TOKENS]: mode } })
    const { graph, id } = stage(
      frame('Dark', inMode('dark'), box('Inherits'), box('Light', inMode('light')))
    )
    addTokens(graph, { color: [RED, BLUE] }, THEME)
    const valueOn = (name: string) => graph.resolveColorVariableForNode(id(name), 'color')
    expect(['Inherits', 'Light'].map(valueOn)).toEqual([BLUE, RED])
  })
})

test('a layer follows a variable until it is unbound or the variable is removed', () => {
  const fill: Fill = { type: 'SOLID', color: RED, visible: true, opacity: 1 }
  const { graph, layer } = stage(box('Box', { fills: [fill] }))
  addTokens(graph, { red: [RED] })
  const { id } = layer('Box')
  const bound = () => layer('Box').boundVariables[FILL]

  graph.bindVariable(id, FILL, 'red')
  expect(bound()).toBe('red')
  graph.unbindVariable(id, FILL)
  expect(bound()).toBeUndefined()

  graph.bindVariable(id, FILL, 'red')
  graph.removeVariable('red')
  expect(bound()).toBeUndefined()
  expect(graph.variables.size).toBe(0)
})

describe('a mode made the default', () => {
  /** Makes one mode the default, and gives the modes as they are listed then. */
  function modesAfter(positions: (string | undefined)[], chosen: string) {
    const graph = new SceneGraph()
    const [first, ...others] = positions.map((sortPosition, index) => ({
      modeId: `m${index}`,
      name: `Mode ${index}`,
      ...(sortPosition && { sortPosition })
    }))
    graph.addCollection({
      id: TOKENS,
      name: 'Tokens',
      modes: [first, ...others],
      defaultModeId: first.modeId,
      variableIds: []
    })
    graph.setDefaultMode(TOKENS, chosen)
    return graph.variableCollections.get(TOKENS)?.modes ?? []
  }

  test('comes first, and the others keep their places', () => {
    const [chosen, ...others] = modesAfter(['a', 'b', 'c'], 'm2')
    expect(chosen.modeId).toBe('m2')
    expect(String(chosen.sortPosition) < 'a').toBe(true)
    expect(others).toMatchObject([
      { modeId: 'm0', sortPosition: 'a' },
      { modeId: 'm1', sortPosition: 'b' }
    ])
  })

  test('comes first even if no place is left before the others', () => {
    const modes = modesAfter(['!', '"'], 'm1')
    const [first, second] = modes.map(({ sortPosition }) => String(sortPosition))
    expect(modes[0].modeId).toBe('m1')
    expect(first < second).toBe(true)
  })

  test('gets no place in a collection whose modes have none', () => {
    const modes = modesAfter([undefined, undefined], 'm1')
    expect(modes.map(({ sortPosition }) => sortPosition)).toEqual([undefined, undefined])
  })
})

import { describe, expect, test } from 'bun:test'

import { drawn } from '#core-tests/helpers/drawn'

import { defineVars, designVar, Frame, Rectangle, Text } from '@kalka/design-jsx'
import { SceneGraph, type Variable } from '@kalka/scene-graph'

/** A space of 14, or 6 when dense, and a green and a blue. */
function tokens() {
  const graph = new SceneGraph()
  graph.addCollection({
    id: 'theme',
    name: 'Theme',
    modes: ['airy', 'dense'].map((modeId) => ({ modeId, name: modeId })),
    defaultModeId: 'airy',
    variableIds: []
  })
  const add = (
    id: string,
    type: Variable['type'],
    airy: Variable['valuesByMode'][string],
    dense = airy
  ) =>
    graph.addVariable({
      id,
      name: `Theme/${id}`,
      type,
      collectionId: 'theme',
      valuesByMode: { airy, dense },
      description: '',
      hiddenFromPublishing: false
    })
  add('space', 'FLOAT', 14, 6)
  add('green', 'COLOR', { r: 0, g: 1, b: 0, a: 1 })
  add('blue', 'COLOR', { r: 0, g: 0, b: 1, a: 1 })
  return graph
}

const space = designVar('space')
const dots = [Rectangle({ w: 30, h: 10 }), Rectangle({ w: 30, h: 10 })]

describe('a number', () => {
  test('sets every side of a shorthand, and the size that hugs it', async () => {
    const column = Frame({
      flex: 'col',
      w: 80,
      h: 'hug',
      gap: space,
      p: space,
      rounded: space,
      children: dots
    })
    const { layer } = await drawn(column, { graph: tokens() })
    expect([layer.itemSpacing, layer.height]).toEqual([14, 62])
    const sides = ['Top', 'Right', 'Bottom', 'Left'].map((side) => `padding${side}`)
    const spaced = ['cornerRadius', 'itemSpacing', ...sides].map((field) => [field, 'space'])
    expect(layer.boundVariables).toEqual(Object.fromEntries(spaced))
  })

  test('gives way to a side written out', async () => {
    const { layer } = await drawn(Frame({ w: 80, h: 80, p: space, px: 5, pt: 1 }), {
      graph: tokens()
    })
    expect([layer.paddingTop, layer.paddingRight, layer.paddingBottom, layer.paddingLeft]).toEqual([
      1, 5, 14, 5
    ])
    expect(layer.boundVariables).toEqual({ paddingBottom: 'space' })
  })

  test('is both gaps of a grid, whatever one of them says', async () => {
    const grid = Frame({ grid: true, columns: 2, w: 80, h: 80, gap: space, columnGap: 3 })
    const { layer } = await drawn(grid, { graph: tokens() })
    expect(layer).toMatchObject({
      gridColumnGap: 14,
      gridRowGap: 14,
      boundVariables: { gridColumnGap: 'space', gridRowGap: 'space' }
    })
  })

  test('is found by its name, for the size of a layer and of its text', async () => {
    const vars = defineVars({ step: { name: 'Theme/space', value: 14 } })
    const props = { w: vars.step, size: vars.step, lineHeight: vars.step, letterSpacing: vars.step }
    const { layer } = await drawn(Text({ ...props, children: 'a' }), { graph: tokens() })
    expect(layer).toMatchObject({
      fontSize: 14,
      boundVariables: {
        width: 'space',
        fontSize: 'space',
        lineHeight: 'space',
        letterSpacing: 'space'
      }
    })
  })

  test('has the value of the mode around it', async () => {
    const graph = tokens()
    const dense = graph.createNode('FRAME', graph.getPages()[0].id, {
      variableModes: { theme: 'dense' }
    })
    const column = Frame({ flex: 'col', w: 80, h: 'hug', p: space, children: dots })
    const { layer } = await drawn(column, { graph, parentId: dense.id })
    expect(graph.resolveNumberVariableForNode(layer.id, 'space')).toBe(6)
    expect(layer.height).toBe(32)
  })

  test('is not a color, nor a variable that does not exist', async () => {
    for (const gap of [designVar('green'), designVar('width', 14)])
      await expect(drawn(Frame({ gap }), { graph: tokens() })).rejects.toThrow(
        'Expected a FLOAT variable'
      )
  })
})

describe('a color', () => {
  const vars = defineVars({ brand: { id: 'green', name: 'Theme/green' } })

  test.each([
    ['an element', Frame({ w: 9, h: 9, fill: vars.brand })],
    ['code', `<Frame w={9} h={9} fill={designVar('green', '#fff')} />`]
  ])('fills a layer, in %s', async (_, design) => {
    const { layer } = await drawn(design, { graph: tokens() })
    expect(layer.boundVariables).toEqual({ 'fills/0/color': 'green' })
    expect(layer.fills).toMatchObject([{ type: 'SOLID' }])
  })

  test('can be bound to a paint by its place', async () => {
    const bind = { 'strokes/0/color': designVar('blue', '#000'), 'fills/0/color': 'green' }
    const { layer } = await drawn(Frame({ fill: '#FFF', stroke: '#000', bind }), {
      graph: tokens()
    })
    expect(layer.boundVariables).toEqual({ 'strokes/0/color': 'blue', 'fills/0/color': 'green' })
  })
})

test('variables work in code as in elements', async () => {
  const code = '<Frame w={80} h="hug" flex="col" p={designVar("space", 14)} />'
  const { layer } = await drawn(code, { graph: tokens() })
  expect([layer.paddingTop, layer.boundVariables.paddingTop]).toEqual([14, 'space'])
})

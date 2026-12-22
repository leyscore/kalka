import { describe, expect, test } from 'bun:test'

import { parsePenFile, type PenNode, type PenVariable } from '../src'
import { isVarRef } from '../src/variables'
import { importNode, importNodes, layer } from './import'

const WHITE = { r: 1, g: 1, b: 1, a: 1 }
const BLACK = { r: 0, g: 0, b: 0, a: 1 }

test('a dollar sign and a name is a variable', () => {
  for (const reference of ['$x', '$--spacing-lg', '$color.background', '$merk-blauw'])
    expect(isVarRef(reference)).toBe(true)
  for (const value of ['24', 'price$', '', '$', 24, undefined, null])
    expect(isVarRef(value)).toBe(false)
})

describe.each(['', '--'])('variables named with the prefix %p', (prefix) => {
  const variables: Record<string, PenVariable> = {
    [`${prefix}ink`]: { type: 'color', value: '#ffffff' },
    [`${prefix}font`]: { type: 'string', value: 'Barlow' },
    [`${prefix}space`]: { type: 'number', value: 24 }
  }
  const ink = `$${prefix}ink`
  const space = `$${prefix}space`

  test('colour fills and strokes, which stay linked to them', () => {
    const graph = importNodes(
      [
        {
          id: 'node',
          type: 'frame',
          fill: ['#000000', { type: 'color', color: ink }],
          stroke: { align: 'center', thickness: 1, fill: ink }
        }
      ],
      { variables }
    )
    const { fills, strokes, boundVariables } = layer(graph, 'node')

    expect(fills.map(({ color }) => color)).toEqual([BLACK, WHITE])
    expect(strokes[0].color).toEqual(WHITE)
    expect(Object.keys(boundVariables)).toEqual(['fills[1]', 'strokes[0]'])
    for (const id of Object.values(boundVariables))
      expect(graph.variables.get(id)?.name).toBe(`${prefix}ink`)
  })

  test('name fonts, but not words', () => {
    const font = `$${prefix}font`
    const node = importNode({ type: 'text', content: font, fontFamily: font }, { variables })

    expect(node).toMatchObject({ text: font, fontFamily: 'Barlow' })
    expect(node.boundVariables).toHaveProperty('fontFamily')
  })

  test('size, space and round a frame', () => {
    expect(
      importNode(
        { type: 'frame', width: space, gap: space, padding: [space, 8], cornerRadius: space },
        { variables }
      )
    ).toMatchObject({
      width: 24,
      itemSpacing: 24,
      paddingTop: 24,
      paddingRight: 8,
      paddingBottom: 24,
      cornerRadius: 24
    })
  })

  test('that do not exist stand for nothing, and link nothing', () => {
    const missing = `$${prefix}missing`

    expect(
      importNode({ type: 'frame', fill: missing, width: missing, gap: missing })
    ).toMatchObject({
      fills: [{ color: BLACK }],
      width: 0,
      itemSpacing: 0,
      boundVariables: {}
    })
    expect(importNode({ type: 'text', fontFamily: missing }).fontFamily).toBe('')
  })
})

test('names with and without dashes are different variables', () => {
  const graph = importNodes(
    [
      { id: 'plain', type: 'frame', fill: '$ink' },
      { id: 'dashed', type: 'frame', fill: '$--ink' }
    ],
    {
      variables: {
        ink: { type: 'color', value: '#000000' },
        '--ink': { type: 'color', value: '#ffffff' }
      }
    }
  )

  expect(layer(graph, 'plain').fills[0].color).toEqual(BLACK)
  expect(layer(graph, 'dashed').fills[0].color).toEqual(WHITE)
})

describe('themes', () => {
  const themes = { theme: ['Light', 'Dark'] }
  const variables: Record<string, PenVariable> = {
    ink: {
      type: 'color',
      value: [
        { value: '#000000', theme: { theme: 'Light' } },
        { value: '#ffffff80', theme: { theme: 'Dark' } }
      ]
    },
    space: { type: 'number', value: [{ value: 4 }, { value: 8, theme: { theme: 'Dark' } }] },
    round: { type: 'number', value: 3 }
  }
  const nodes: PenNode[] = [
    { id: 'light', type: 'frame', gap: '$space' },
    { id: 'dark', type: 'frame', gap: '$space', fill: '$ink', theme: { theme: 'Dark' } }
  ]

  test('are modes of the collection, each with a value of every variable', () => {
    const graph = importNodes(nodes, { themes, variables })
    const [collection] = graph.variableCollections.values()
    const values = Object.fromEntries(
      [...graph.variables.values()].map(({ name, valuesByMode }) => [
        name,
        collection.modes.map(({ modeId }) => valuesByMode[modeId])
      ])
    )

    expect(collection.modes.map(({ name }) => name)).toEqual(['Light', 'Dark'])
    expect(values).toMatchObject({ space: [4, 8], round: [3, 3], ink: [BLACK, { r: 1 }] })
  })

  test('choose the values of a node, whose colours show the default mode’s', () => {
    const graph = importNodes(nodes, { themes, variables })
    const [collection] = graph.variableCollections.values()
    const { itemSpacing, fills } = layer(graph, 'dark')

    expect(layer(graph, 'light').itemSpacing).toBe(4)
    expect(itemSpacing).toBe(8)
    expect(fills[0].color).toEqual(BLACK)
    expect(graph.activeMode.get(collection.id)).toBe(collection.modes[1].modeId)
  })

  test('are one default mode when the document has none', () => {
    const [collection] = importNodes([], { variables }).variableCollections.values()

    expect(collection.modes.map(({ name }) => name)).toEqual(['Default'])
  })
})

test('a variable of a type Kalka does not have is kept as text', () => {
  const variables = { flag: { type: 'boolean', value: true } }

  const [variable] = parsePenFile(JSON.stringify({ variables, children: [] })).variables.values()

  expect(variable.type).toBe('STRING')
  expect(Object.values(variable.valuesByMode)).toEqual(['true'])
})

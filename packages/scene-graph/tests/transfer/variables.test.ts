import { describe, expect, test } from 'bun:test'

import { prepareVariableTransfer, SceneGraph } from '@kalka/scene-graph'

import { addTokens, RED, TOKENS } from '../helpers/tokens'

/** A color and a variable that stands for it, with new ids for all there is. */
function tokens() {
  const graph = new SceneGraph()
  addTokens(graph, { red: [RED], danger: [{ aliasId: 'red' }] })
  return {
    variables: [...graph.variables.values()],
    collections: [...graph.variableCollections.values()],
    ids: {
      variables: new Map([
        ['red', 'new red'],
        ['danger', 'new danger']
      ]),
      collections: new Map([[TOKENS, 'new tokens']]),
      modes: new Map([['light', 'new light']])
    }
  }
}

type Tokens = ReturnType<typeof tokens>

const prepare = ({ variables, collections, ids }: Tokens) =>
  prepareVariableTransfer(variables, collections, ids)

test('copied variables have new ids, and share nothing with the original', () => {
  const given = tokens()
  const before = structuredClone(given)
  const { collections, variables } = prepare(given)
  expect(collections).toMatchObject([
    { id: 'new tokens', defaultModeId: 'new light', variableIds: ['new red', 'new danger'] }
  ])
  expect(variables).toMatchObject([
    { id: 'new red', valuesByMode: { 'new light': RED } },
    {
      id: 'new danger',
      collectionId: 'new tokens',
      valuesByMode: { 'new light': { aliasId: 'new red' } }
    }
  ])

  expect(variables[0].valuesByMode['new light']).not.toBe(given.variables[0].valuesByMode.light)
  collections[0].modes[0].name = 'Changed'
  expect(given).toEqual(before)
})

describe('variables are not copied', () => {
  const faults: [string, (given: Tokens) => unknown, string][] = [
    [
      'with a value for a mode that their collection lacks',
      ({ variables: [red] }) => {
        red.valuesByMode = { other: 12 }
      },
      'Unknown mode'
    ],
    ['twice', ({ variables }) => variables.push(variables[0]), 'Duplicate source'],
    [
      'without a new id',
      ({ ids }) => ids.variables.delete('red'),
      'Missing variable transfer mapping'
    ],
    [
      'under the same new id',
      ({ ids }) => ids.variables.set('danger', 'new red'),
      'Colliding variable'
    ]
  ]
  test.each(faults)('%s', (_, spoil, message) => {
    const given = tokens()
    spoil(given)
    expect(() => prepare(given)).toThrow(message)
  })
})

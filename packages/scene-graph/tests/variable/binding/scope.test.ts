import { describe, expect, test } from 'bun:test'

import { box, frame, stage } from '#scene-graph-tests/helpers/stage'
import { addTokens } from '#scene-graph-tests/helpers/tokens'

import { reconcileVariableBindings, variablesResolvingThrough } from '@kalka/scene-graph'

/** Layers with a width of 10 that follow variables with other values, as imported ones may. */
function outdated() {
  const follow = (width: string) => ({ width: 10, boundVariables: { width } })
  const s = stage(
    frame('Frame', follow('alias'), box('Inside', follow('small'))),
    box('Outside', follow('small'))
  )
  addTokens(s.graph, {
    large: [40],
    small: [24],
    alias: [{ aliasId: 'large' }],
    'alias of alias': [{ aliasId: 'alias' }]
  })
  const widths = () => ['Frame', 'Inside', 'Outside'].map((name) => s.layer(name).width)
  return { graph: s.graph, id: s.id, widths }
}

test('a variable is behind all that stand for it, at any distance', () => {
  const { graph } = outdated()
  expect(variablesResolvingThrough(graph, ['large'])).toEqual(
    new Set(['large', 'alias', 'alias of alias'])
  )
})

describe('layers take the values of their variables', () => {
  test('only where one of the given variables is behind them', () => {
    const { graph, id, widths } = outdated()
    expect(reconcileVariableBindings(graph, { variables: ['large'] })).toEqual([id('Frame')])
    expect(widths()).toEqual([40, 10, 10])
  })

  test('only in the given layer', () => {
    const { graph, id, widths } = outdated()
    reconcileVariableBindings(graph, { subtrees: [id('Frame')] })
    expect(widths()).toEqual([40, 24, 10])
  })
})

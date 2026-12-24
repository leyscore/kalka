import { expect, test } from 'bun:test'

import { firstPageId } from '#core-tests/helpers/scene'
import { paintOf } from '#core-tests/helpers/sketch'

import { createLinter } from '@kalka/core/lint'
import { SceneGraph } from '@kalka/scene-graph'

const INK = { r: 0.5, g: 0.5, b: 0.5, a: 1 }

/** How many colors the rule reports on a shape painted as the variable `ink`, bound as given. */
function reported(boundVariables: Record<string, string>): number {
  const graph = new SceneGraph()
  const { id: collectionId } = graph.createCollection('Colors')
  const { id: ink } = graph.createVariable('ink', 'COLOR', collectionId, INK)
  graph.createNode('RECTANGLE', firstPageId(graph), {
    fills: [paintOf(INK)],
    boundVariables: Object.fromEntries(Object.keys(boundVariables).map((field) => [field, ink]))
  })
  return createLinter({ preset: 'recommended', rules: ['no-hardcoded-colors'] }).lintGraph(graph)
    .messages.length
}

test('a color is hardcoded until the fill itself is bound', () => {
  expect(reported({})).toBe(1)
  expect(reported({ 'fills/0/color': 'ink' })).toBe(0)
})

test('a binding of all the fills, which nothing draws from, does not count', () => {
  expect(reported({ fills: 'ink' })).toBe(1)
})

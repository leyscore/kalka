import { expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

/** A layer with one gray fill, and a color, a number, a text and a boolean variable to bind. */
function setup(set: Partial<SceneNode> = {}) {
  const graph = new SceneGraph()
  const { id: tokens } = graph.createCollection('Tokens')
  const gray = { r: 0.5, g: 0.5, b: 0.5, a: 1 }
  const variables: Record<string, string> = {
    color: graph.createVariable('color', 'COLOR', tokens, gray).id,
    number: graph.createVariable('number', 'FLOAT', tokens, 16).id,
    text: graph.createVariable('text', 'STRING', tokens, 'Hi').id,
    boolean: graph.createVariable('boolean', 'BOOLEAN', tokens, true).id
  }
  const layer = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    fills: [{ type: 'SOLID', color: gray, opacity: 1, visible: true }],
    ...set
  })
  const bind = (field: string, variable: string) =>
    graph.bindVariable(layer.id, field, variables[variable] ?? variable)
  return { graph, layer, bind, variables }
}

test('binding a fill tells those who follow the layer', () => {
  const { graph, layer, bind, variables } = setup()
  const heard: unknown[] = []
  graph.onNodeEvents({ updated: (id, { boundVariables }) => heard.push([id, boundVariables]) })

  bind('fills/0/color', 'color')
  expect(heard).toEqual([[layer.id, { 'fills/0/color': variables.color }]])
})

test.each([
  ['fills/0/color', 'missing', 'Variable "missing" not found'],
  ['fills/0/color', 'number', 'Cannot bind FLOAT variable to color field'],
  ['fills/1/color', 'color', 'Index 1 out of range for fills (length 1)'],
  ['strokes/0/color', 'color', 'Index 0 out of range for strokes (length 0)'],
  ['opacity', 'color', 'Cannot bind COLOR variable to scalar field'],
  ['text', 'number', 'Cannot bind FLOAT variable to string field'],
  ['visible', 'text', 'Cannot bind STRING variable to boolean field'],
  ['shininess', 'number', 'Unknown binding field "shininess"']
])('%s does not take the variable %s', (field, variable, reason) => {
  const { layer, bind } = setup()
  expect(() => bind(field, variable)).toThrow(reason)
  expect(layer.boundVariables).toEqual({})
})

test('binding one fill drops a binding of all the fills, which nothing draws from', () => {
  const { layer, bind, variables } = setup({ boundVariables: { fills: 'old', opacity: 'kept' } })
  bind('fills/0/color', 'color')
  expect(layer.boundVariables).toEqual({ 'fills/0/color': variables.color, opacity: 'kept' })
})

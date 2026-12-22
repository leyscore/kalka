import { describe, expect, test } from 'bun:test'

import { reopenLayer } from '#core-tests/helpers/fig/file'
import {
  COMPONENT_SPACE,
  modeOf,
  openNestedBinding,
  PLACED_SPACE
} from '#core-tests/helpers/fig/nested-binding'

import { createEditor } from '@kalka/core/editor'
import { FigmaAPI } from '@kalka/core/figma-api'
import type { SceneNode } from '@kalka/scene-graph'

function open() {
  const document = openNestedBinding({ inherits: true })
  const { graph, nested } = document
  const api = new FigmaAPI(graph)
  createEditor({ graph })
  return {
    ...document,
    api,
    async rescale({ id }: SceneNode, factor: number) {
      api.getNodeById(id)?.rescale(factor)
      // Instances follow their component once the edit is over.
      await Promise.resolve()
    },
    set: (variable: string, value: number) =>
      api.setVariableValue(variable, modeOf(graph, nested, variable), value)
  }
}

const boxes = (outer: SceneNode, inner: SceneNode) => ({
  outer: [outer.width, outer.height],
  inner: [inner.width, inner.height],
  padding: [inner.paddingLeft, inner.paddingRight]
})

test('a binding made in an instance leaves the others to follow the component', async () => {
  const { api, nested, template } = open()
  api.bindVariable(nested.id, 'paddingLeft', PLACED_SPACE)
  api.bindVariable(template.id, 'paddingRight', COMPONENT_SPACE)
  await Promise.resolve()

  expect(nested.boundVariables).toMatchObject({
    paddingLeft: PLACED_SPACE,
    paddingRight: COMPONENT_SPACE
  })
  expect(nested.variableBindingScales.paddingRight).toBe(0.25)
  expect(nested.paddingRight).toBe(5)

  api.unbindVariable(nested.id, 'paddingRight')
  api.bindVariable(template.id, 'paddingTop', COMPONENT_SPACE)
  await Promise.resolve()

  expect(nested.boundVariables).toMatchObject({
    paddingLeft: PLACED_SPACE,
    paddingTop: COMPONENT_SPACE
  })
  expect(nested.boundVariables).not.toHaveProperty('paddingRight')
})

describe('scaling a layer of a component', () => {
  test('scales what an instance inherits, here and in the saved file', async () => {
    const { graph, placed, nested, template, rescale, set } = open()
    await rescale(placed, 0.5)
    await rescale(template, 2)

    const scaled = { outer: [22.5, 7], inner: [12.5, 7], padding: [5, 2.5] }
    expect(boxes(placed, nested)).toEqual(scaled)
    expect(nested.variableBindingScales.paddingLeft).toBe(0.25)
    set(COMPONENT_SPACE, 40)
    expect([placed.width, nested.width, nested.paddingLeft]).toEqual([27.5, 17.5, 10])
    set(COMPONENT_SPACE, 20)

    const { layer, inner } = await reopenLayer(graph, placed)
    expect(boxes(layer, inner)).toEqual(scaled)
  })

  test('leaves a binding of the instance in its own units', async () => {
    const { graph, api, placed, nested, template, rescale, set } = open()
    await rescale(placed, 0.5)
    await rescale(template, 2)
    api.bindVariable(nested.id, 'paddingLeft', PLACED_SPACE)
    expect([placed.width, nested.width, nested.paddingLeft]).toEqual([20.5, 10.5, 3])

    await rescale(template, 2)

    const scaled = { outer: [28, 14], inner: [18, 14], padding: [3, 5] }
    expect(boxes(placed, nested)).toEqual(scaled)
    expect(nested.variableBindingScales.paddingLeft).toBe(0.25)
    set(PLACED_SPACE, 16)
    expect([placed.width, nested.width, nested.paddingLeft]).toEqual([29, 19, 4])
    set(PLACED_SPACE, 12)

    const { layer, inner } = await reopenLayer(graph, placed)
    expect(boxes(layer, inner)).toEqual(scaled)
  })
})

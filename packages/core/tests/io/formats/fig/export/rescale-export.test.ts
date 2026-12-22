import { describe, expect, test } from 'bun:test'

import { reopenLayer } from '#core-tests/helpers/fig/file'
import { modeOf, openNestedBinding, PLACED_SPACE } from '#core-tests/helpers/fig/nested-binding'

import { createEditor } from '@kalka/core/editor'
import { FigmaAPI } from '@kalka/core/figma-api'
import { symbolDataOf } from '@kalka/fig/instance-overrides'
import { setInstanceOverride, type SceneNode } from '@kalka/scene-graph'

const sizes = (outer: SceneNode, inner: SceneNode) => ({
  outer: [outer.width, outer.height, outer.paddingRight],
  inner: [inner.width, inner.paddingLeft, inner.paddingRight]
})

describe.each([0.5, 2])('an opened instance scaled by %d', (scale) => {
  test.each([
    ['its component’s padding', 10],
    ['a padding of its own', 12]
  ])('with %s is saved as it now is', async (_whose, paddingLeft) => {
    const { graph, placed, nested } = openNestedBinding()
    const api = new FigmaAPI(graph)
    for (const { id } of [placed, nested]) api.bindVariable(id, 'paddingRight', PLACED_SPACE)
    if (paddingLeft !== placed.paddingLeft) {
      createEditor({ graph }).updateNodeWithUndo(placed.id, { paddingLeft })
      setInstanceOverride(
        placed.instanceOverrides,
        placed.id,
        placed.id,
        'paddingLeft',
        paddingLeft
      )
    }

    api.getNodeById(placed.id)?.rescale(scale)

    const width = 23 + paddingLeft
    const scaled = {
      outer: [width, 7, 6].map((size) => size * scale),
      inner: [17, 6, 6].map((size) => size * scale)
    }
    expect(sizes(placed, nested)).toEqual(scaled)

    const { graph: reopened, layer, inner, record } = await reopenLayer(graph, placed)
    expect(sizes(layer, inner)).toEqual(scaled)
    expect(layer.paddingLeft).toBe(paddingLeft * scale)
    expect(layer.componentScale).toBe(scale / 2)
    expect(inner.variableBindingScales.paddingLeft).toBe(scale / 2)
    // The one size it overrides is its own.
    const { symbolID, symbolOverrides = [] } = symbolDataOf(record) ?? {}
    const sized = symbolOverrides.filter(({ size }) => size)
    expect(sized.map(({ guidPath }) => guidPath?.guids)).toEqual(symbolID ? [[symbolID]] : [])

    // Its variable still drives it.
    const variable = inner.boundVariables.paddingLeft
    new FigmaAPI(reopened).setVariableValue(variable, modeOf(reopened, inner, variable), 16)
    expect(inner.paddingLeft).toBe(8 * scale)
    expect(layer.width).toBe((width + 6) * scale)
  })
})

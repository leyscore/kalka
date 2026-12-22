import { describe, expect, test } from 'bun:test'

import { reopenLayer } from '#core-tests/helpers/fig/file'
import { readFixture } from '#core-tests/helpers/fig/fixtures'
import {
  COMPONENT_SPACE,
  modeOf,
  openNestedBinding,
  PLACED_SPACE
} from '#core-tests/helpers/fig/nested-binding'
import * as v from 'valibot'

import { createEditor } from '@kalka/core/editor'
import { FigmaAPI } from '@kalka/core/figma-api'
import { cloneInstanceOverrideState, type SceneGraph } from '@kalka/scene-graph'

/** What Figma measured in the instance after the padding of its component was edited. */
const { componentEdit: figma } = readFixture(
  'nested-binding-authoring.json',
  v.looseObject({
    componentEdit: v.looseObject({
      sourcePaddingTop: v.number(),
      paddingTop: v.number(),
      height: v.number()
    })
  })
)

describe('a variable bound inside an instance', () => {
  test.each<[string, (graph: SceneGraph) => Pick<FigmaAPI, 'bindVariable'>]>([
    ['the editor', (graph) => createEditor({ graph })],
    ['the Figma API', (graph) => new FigmaAPI(graph)]
  ])('by %s counts in the units of the placed instance, once reopened too', async (_by, writer) => {
    const { graph, placed, nested } = openNestedBinding()
    const { bindVariable } = writer(graph)

    for (const { id } of [nested, placed]) bindVariable(id, 'paddingRight', PLACED_SPACE)

    expect([nested.paddingRight, placed.paddingRight]).toEqual([6, 6])
    expect([nested.width, placed.width]).toEqual([17, 33])
    const { layer, inner } = await reopenLayer(graph, placed)
    expect([inner.paddingRight, layer.paddingRight]).toEqual([6, 6])
    expect(inner.boundVariables).toHaveProperty('paddingRight')
    expect(inner.variableBindingScales.paddingRight).toBe(0.5)
  })

  test('stays as it is when the component is edited, which can be undone', async () => {
    const { graph, placed, nested, innerComponent } = openNestedBinding()
    const editor = createEditor({ graph })
    editor.bindVariable(nested.id, 'paddingRight', PLACED_SPACE)

    editor.updateNodeWithUndo(innerComponent.id, { paddingTop: figma.sourcePaddingTop })
    await Promise.resolve()

    expect(nested).toMatchObject({
      paddingTop: figma.paddingTop,
      height: figma.height,
      componentScale: 0.25,
      paddingRight: 6
    })
    expect(nested.boundVariables.paddingRight).toBe(PLACED_SPACE)
    expect(placed.variableAssignmentScales.paddingRight).toBe(0.5)
    editor.bindVariable(nested.id, 'itemSpacing', PLACED_SPACE)
    expect(nested.itemSpacing).toBe(6)

    // Back over the second binding, then over the edit of the component.
    editor.undo.undo()
    editor.undo.undo()
    await Promise.resolve()
    expect([nested.paddingTop, nested.paddingRight]).toEqual([1, 6])
    editor.undo.redo()
    await Promise.resolve()
    expect(nested.paddingTop).toBe(2)
  })
})

describe('a variable bound in the component', () => {
  test('reaches the instance through both scales as it changes, once reopened too', async () => {
    const { graph, placed, nested } = openNestedBinding({ inherits: true })
    const editor = createEditor({ graph })
    const paddings = [nested.paddingLeft]
    const step = (take: () => void) => {
      take()
      paddings.push(nested.paddingLeft)
    }

    step(() =>
      editor.updateVariableValue(COMPONENT_SPACE, modeOf(graph, nested, COMPONENT_SPACE), 40)
    )
    step(() => editor.undo.undo())
    step(() => editor.undo.redo())

    expect(paddings).toEqual([5, 10, 5, 10])
    const { inner } = await reopenLayer(graph, placed)
    expect(inner.paddingLeft).toBe(10)
    expect(inner.variableBindingScales.paddingLeft).toBe(0.25)
    expect(inner.boundVariables).toHaveProperty('paddingLeft')
  })

  test('counts in the units of the instance once bound there too, until undone', () => {
    const { graph, placed, nested } = openNestedBinding({ inherits: true })
    const editor = createEditor({ graph })
    const own = cloneInstanceOverrideState(placed.instanceOverrides)
    const now = () => [nested.paddingLeft, nested.variableBindingScales.paddingLeft]
    expect(now()).toEqual([5, 0.25])

    editor.bindVariable(nested.id, 'paddingLeft', COMPONENT_SPACE)
    expect(now()).toEqual([10, 0.5])

    editor.undo.undo()
    expect(now()).toEqual([5, 0.25])
    expect(placed.instanceOverrides).toEqual(own)

    editor.undo.redo()
    expect(now()).toEqual([10, 0.5])
    editor.unbindVariable(nested.id, 'paddingLeft')
    editor.undo.undo()
    expect(now()).toEqual([10, 0.5])
  })
})

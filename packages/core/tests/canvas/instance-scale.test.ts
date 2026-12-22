import { describe, expect, test } from 'bun:test'

import { expectDrawnAsInFigma } from '#core-tests/helpers/canvas/exported'
import { NestedLayoutScaleFixture, readFixture } from '#core-tests/helpers/fig/fixtures'
import {
  COMPONENT_SPACE,
  modeOf,
  openNestedBinding,
  PLACED_SPACE
} from '#core-tests/helpers/fig/nested-binding'
import { record } from '#core-tests/helpers/fig/records'

import { createEditor } from '@kalka/core/editor'
import { materializeDocument } from '@kalka/fig'
import { rescaleNodeTree, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

// Each picture is what Figma exported, at 8 times the size, after the same edits of the same
// file. In all of them an instance is scaled down inside another instance.

const drawnAsInFigma = (graph: SceneGraph, layer: SceneNode, picture: string) =>
  expectDrawnAsInFigma(graph, layer, `${picture}-figma.png`, 8)

describe('a padding in a scaled instance', () => {
  function open() {
    const { before, blobs, ids } = readFixture('nested-layout-scale.json', NestedLayoutScaleFixture)
    const documentId = { sessionID: 0, localID: 0 }
    const { graph, sources } = materializeDocument(
      [{ ...record(0, 'DOCUMENT'), guid: documentId }, ...before],
      blobs.map((blob) => Uint8Array.fromBase64(blob)),
      { derivedBounds: true }
    )
    const placed = graph.getNode(sources.get(ids.instance) ?? '')
    if (!placed) throw new Error('The file has no instance')
    const editor = createEditor({ graph })
    editor.updateNodeWithUndo(placed.id, { paddingLeft: 13 })
    return { graph, editor, placed, nested: graph.getChildren(placed.id)[0] }
  }

  test('is drawn as Figma does when it is typed', async () => {
    const { graph, editor, placed, nested } = open()
    editor.updateNodeWithUndo(nested.id, { paddingLeft: 7 })
    expect(await drawnAsInFigma(graph, placed, 'nested-layout-scale')).toEqual([300, 56])
  })

  test('is drawn the same when a variable gives it, scaled', async () => {
    const { graph, editor, placed, nested } = open()
    const spacing = graph.createCollection('Spacing')
    const gap = graph.createVariable('Gap', 'FLOAT', spacing.id, 10)
    graph.updateNode(nested.id, {
      boundVariables: { paddingLeft: gap.id },
      variableBindingScales: { paddingLeft: 0.25 }
    })
    editor.updateVariableValue(gap.id, spacing.defaultModeId, 28)
    expect(await drawnAsInFigma(graph, placed, 'nested-layout-scale')).toEqual([300, 56])
  })
})

describe('a variable in a scaled instance', () => {
  function open(options?: Parameters<typeof openNestedBinding>[0]) {
    const file = openNestedBinding(options)
    const editor = createEditor({ graph: file.graph })
    /** Gives the variable a value, and tells the left padding that follows from it. */
    const paddingFrom = (variableId: string, value: number) => {
      const mode = modeOf(file.graph, file.nested, variableId)
      editor.updateVariableValue(variableId, mode, value)
      return file.nested.paddingLeft
    }
    return { ...file, editor, paddingFrom }
  }

  /** The same, where both instances also take their right padding from a variable of 12. */
  function openBoundOnTheRight() {
    const file = open()
    for (const { id } of [file.placed, file.nested])
      file.editor.bindVariable(id, 'paddingRight', PLACED_SPACE)
    expect(file.nested.paddingRight).toBe(6)
    return file
  }

  test('counts in the scale of the instance that binds it', async () => {
    const { graph, placed, nested, paddingFrom } = open()
    expect(nested.boundVariables.paddingLeft).toBe(PLACED_SPACE)
    expect(paddingFrom(PLACED_SPACE, 16)).toBe(8)
    expect(paddingFrom(PLACED_SPACE, 12)).toBe(6)
    expect(await drawnAsInFigma(graph, placed, 'nested-binding-ownership')).toEqual([268, 56])
  })

  test('counts in the scale of the component when that is what binds it', async () => {
    const { graph, placed, nested, paddingFrom } = open({ inherits: true })
    expect(nested.boundVariables.paddingLeft).toBe(COMPONENT_SPACE)
    expect(paddingFrom(COMPONENT_SPACE, 60)).toBe(15)
    expect(paddingFrom(COMPONENT_SPACE, 40)).toBe(10)
    expect(await drawnAsInFigma(graph, placed, 'nested-binding-expression')).toEqual([300, 56])
  })

  test('is drawn as Figma does when it is bound here', async () => {
    const { graph, placed } = openBoundOnTheRight()
    expect(await drawnAsInFigma(graph, placed, 'nested-binding-authoring')).toEqual([264, 56])
  })

  test('is drawn as Figma does next to a padding that the component changes', async () => {
    const { graph, editor, placed, nested, innerComponent } = openBoundOnTheRight()
    editor.updateNodeWithUndo(innerComponent.id, { paddingTop: 8 })
    // Instances follow their component a moment later.
    await Promise.resolve()
    expect(nested.paddingTop).toBe(2)
    expect(await drawnAsInFigma(graph, placed, 'nested-component-scale')).toEqual([264, 64])
  })

  test('is scaled with the instance that binds it', async () => {
    const { graph, placed } = openBoundOnTheRight()
    rescaleNodeTree(graph, placed.id, 0.5)
    expect(await drawnAsInFigma(graph, placed, 'nested-owner-rescale')).toEqual([132, 28])
  })

  test('is scaled with the instance in the component that binds it', async () => {
    const { graph, placed, nested, template } = open({ inherits: true })
    rescaleNodeTree(graph, placed.id, 0.5)
    rescaleNodeTree(graph, template.id, 2)
    await Promise.resolve()
    expect(nested.paddingLeft).toBe(5)
    expect(await drawnAsInFigma(graph, placed, 'nested-definition-rescale')).toEqual([180, 56])
  })
})

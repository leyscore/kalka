import { describe, expect, test } from 'bun:test'

import { getNodeOrThrow } from '#core-tests/helpers/assert'
import { paintOf } from '#core-tests/helpers/sketch'

import { createEditor } from '@kalka/core/editor'

function setup() {
  const editor = createEditor()
  const { graph } = editor
  const collection = graph.createCollection('Theme')
  const brand = graph.createVariable('Brand', 'COLOR', collection.id, { r: 1, g: 0, b: 0, a: 1 })
  const width = graph.createVariable('Width', 'FLOAT', collection.id, 120)
  const card = graph.createNode('RECTANGLE', editor.state.currentPageId, {
    fills: [paintOf({ r: 0, g: 0, b: 0, a: 1 })]
  })
  editor.bindVariable(card.id, 'fills/0/color', brand.id)
  editor.bindVariable(card.id, 'width', width.id)
  const bindings = () => getNodeOrThrow(graph, card.id).boundVariables
  return { editor, collection, brand, width, bindings }
}

describe('undoing the removal of a variable', () => {
  test('binds the layers that used it again', () => {
    const { editor, brand, width, bindings } = setup()

    editor.removeVariable(brand.id)
    expect(bindings()).toEqual({ width: width.id })

    editor.undoAction()
    expect(bindings()).toEqual({ 'fills/0/color': brand.id, width: width.id })

    editor.redoAction()
    expect(bindings()).toEqual({ width: width.id })
  })

  test('binds the layers that used its collection again, each time', () => {
    const { editor, collection, brand, width, bindings } = setup()
    const all = { 'fills/0/color': brand.id, width: width.id }

    editor.removeCollection(collection.id)
    expect(bindings()).toEqual({})
    editor.undoAction()
    expect(bindings()).toEqual(all)

    editor.redoAction()
    expect(bindings()).toEqual({})
    editor.undoAction()
    expect(bindings()).toEqual(all)
    expect(editor.getVariablesForCollection(collection.id)).toHaveLength(2)
  })
})

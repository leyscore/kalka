import { describe, expect, test } from 'bun:test'

import { getNodeOrThrow } from '#core-tests/helpers/assert'

import { createEditor } from '@kalka/core/editor'

describe('undoing the removal of a mode', () => {
  test('shows the mode again when it was the one shown, and layers take its values', () => {
    const editor = createEditor()
    const collection = editor.graph.createCollection('Theme')
    const surface = editor.graph.createVariable('Surface', 'COLOR', collection.id, {
      r: 1,
      g: 0,
      b: 0,
      a: 1
    })
    const card = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
      fills: [
        {
          type: 'SOLID',
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          blendMode: 'NORMAL'
        }
      ]
    })
    editor.bindVariable(card.id, 'fills/0/color', surface.id)
    const dark = editor.addMode(collection.id, 'Dark')
    if (!dark) throw new Error('No mode')
    editor.updateVariableValue(surface.id, dark, { r: 0, g: 0, b: 1, a: 1 })
    editor.setActiveMode(collection.id, dark)

    editor.removeMode(collection.id, dark)
    expect(getNodeOrThrow(editor.graph, card.id).fills[0].color).toEqual({ r: 1, g: 0, b: 0, a: 1 })

    editor.undoAction()
    expect(editor.graph.activeMode.get(collection.id)).toBe(dark)
    expect(getNodeOrThrow(editor.graph, card.id).fills[0].color).toEqual({ r: 0, g: 0, b: 1, a: 1 })
  })
})

describe('undoing the removal of a collection', () => {
  test('shows the mode the document was showing, not the default', () => {
    const editor = createEditor()
    const collection = editor.graph.createCollection('Theme')
    const space = editor.graph.createVariable('Space', 'FLOAT', collection.id, 8)
    const compact = editor.addMode(collection.id, 'Compact')
    if (!compact) throw new Error('No mode')
    editor.updateVariableValue(space.id, compact, 4)
    editor.setActiveMode(collection.id, compact)

    editor.removeCollection(collection.id)
    expect(editor.getVariable(space.id)).toBeUndefined()

    editor.undoAction()
    expect(editor.graph.activeMode.get(collection.id)).toBe(compact)
    expect(editor.resolveNumberVariable(space.id)).toBe(4)
    editor.dispose()
  })
})

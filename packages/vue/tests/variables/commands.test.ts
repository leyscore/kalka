import { describe, expect, test } from 'bun:test'

import { ref } from 'vue'

import { createEditor } from '@kalka/core/editor'

import { collectionCommands, variableCommands } from '#vue/variables/commands'

function setup() {
  const editor = createEditor()
  const active = ref('')
  const collections = collectionCommands(editor, active)
  const variables = variableCommands(editor, () => editor.getCollection(active.value) ?? null)
  return { editor, active, collections, variables }
}

describe('collections', () => {
  test('a new one has a mode, and becomes the active one', () => {
    const { editor, active, collections } = setup()

    collections.addCollection()

    expect(editor.getCollection(active.value)).toMatchObject({
      name: 'New collection',
      modes: [{ name: 'Mode 1' }],
      variableIds: []
    })
  })

  test('removing the active one leaves the first of the others active', () => {
    const { editor, active, collections } = setup()
    collections.addCollection()
    const first = active.value
    collections.addCollection()

    collections.removeCollection(active.value)
    expect(active.value).toBe(first)

    collections.removeCollection(first)
    expect(active.value).toBe('')
    expect(editor.getCollections()).toEqual([])
  })

  test('modes are those of the active collection, and there are none without one', () => {
    const { editor, active, collections } = setup()
    collections.addMode()
    expect(editor.getCollections()).toEqual([])

    collections.addCollection()
    collections.addMode()
    expect(editor.getCollection(active.value)?.modes).toHaveLength(2)
  })
})

describe('variables', () => {
  test.each([
    ['COLOR', 'New color', { r: 0, g: 0, b: 0, a: 1 }],
    ['FLOAT', 'New number', 0],
    ['STRING', 'New text', ''],
    ['BOOLEAN', 'New boolean', false]
  ] as const)('a new %s starts as "%s", the same in every mode', (type, name, value) => {
    const { editor, collections, variables } = setup()
    collections.addCollection()
    collections.addMode()

    const variable = editor.getVariable(variables.addVariable(type) ?? '')

    expect(variable).toMatchObject({ type, name })
    expect(Object.values(variable?.valuesByMode ?? {})).toEqual([value, value])
  })

  test('there is nowhere to add one without a collection', () => {
    expect(setup().variables.addVariable('COLOR')).toBeUndefined()
  })
})

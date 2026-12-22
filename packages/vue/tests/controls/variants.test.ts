import { expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'

import { variantPropertyEdits } from '#vue/controls/variants/set'

function componentSet() {
  const editor = createEditor()
  const variants = ['Property 1=Small', 'Property 1=Large'].map(
    (name, index) =>
      editor.graph.createNode('COMPONENT', editor.state.currentPageId, { name, x: index * 200 }).id
  )
  editor.select(variants)
  editor.createComponentSetFromComponents()
  const setId = editor.getSelectedNode()?.id ?? ''
  const names = () =>
    editor.graph.getNode(setId)?.componentPropertyDefinitions.map(({ name }) => name)
  return { editor, setId, names }
}

test('names a new variant property after the ones the set has', () => {
  const { editor, setId, names } = componentSet()
  const edits = variantPropertyEdits(editor, () => setId)
  expect(names()).toEqual(['Property 1'])
  edits.addProperty()
  edits.addProperty('Tone', 'Blue')
  expect(names()).toEqual(['Property 1', 'Property 2', 'Tone'])
})

test('edits the set that is current when they run, and nothing without one', () => {
  const { editor, setId, names } = componentSet()
  const opened: string[] = []
  const edits = variantPropertyEdits(editor, () => opened.at(-1))
  const [property] = editor.getComponentSetPropertyDefs(setId)
  expect(edits.renameProperty(property.id, 'Size')).toBe(false)
  expect(edits.addProperty()).toBeUndefined()
  opened.push(setId)
  expect(edits.renameProperty(property.id, 'Size')).toBe(true)
  expect(names()).toEqual(['Size'])
})

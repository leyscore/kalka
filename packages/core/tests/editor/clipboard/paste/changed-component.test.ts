import { expect, test } from 'bun:test'

import { getNodeOrThrow } from '#core-tests/helpers/assert'

import { createEditor } from '@kalka/core/editor'

test('an instance copied before its component changed pastes as the component is now', async () => {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 100, height: 100 })
  const title = graph.createNode('TEXT', card.id, { name: 'Title', text: 'Old' })
  const note = graph.createNode('TEXT', card.id, { name: 'Note', text: 'Note' })
  const placed = graph.createInstance(card.id, page)
  if (!placed) throw new Error('No instance')
  editor.updateNodeWithUndo(placed.childIds[1], { text: 'Mine' })
  editor.select([placed.id])
  const { snapshot } = await editor.prepareCopy()
  if (!snapshot) throw new Error('Nothing copied')

  editor.updateNodeWithUndo(title.id, { text: 'New' })
  editor.updateNodeWithUndo(note.id, { text: 'Other' })
  graph.createNode('ELLIPSE', card.id, { name: 'Dot' })
  await Promise.resolve()
  editor.select([])
  await editor.pasteSnapshot(snapshot)
  const [pasted] = editor.state.selectedIds
  const shown = () => graph.getChildren(pasted).map(({ name, text }) => [name, text])
  const expected = [
    ['Title', 'New'],
    ['Note', 'Mine'],
    ['Dot', '']
  ]
  expect(shown()).toEqual(expected)

  editor.undoAction()
  expect(graph.getNode(pasted)).toBeUndefined()
  editor.redoAction()
  expect(getNodeOrThrow(graph, pasted).childIds).toHaveLength(3)
  expect(shown()).toEqual(expected)
})

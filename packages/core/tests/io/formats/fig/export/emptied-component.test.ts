import { expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import { exportFigFile, parseFigFile } from '@kalka/core/io/formats/fig'

const settle = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })

test('a document saves once a component shown in another one has no layer left', async () => {
  const editor = createEditor()
  const { graph } = editor
  const pageId = editor.state.currentPageId
  const button = graph.createNode('COMPONENT', pageId, { name: 'Button' })
  const label = graph.createNode('TEXT', button.id, { name: 'Label', text: 'Buy' })
  const card = graph.createNode('COMPONENT', pageId, { name: 'Card' })
  graph.createInstance(button.id, card.id)
  const shown = graph.createInstance(card.id, pageId, { name: 'Shown' })
  const inside = () => graph.getNode(shown?.childIds[0] ?? '')?.childIds.length
  await settle()

  editor.select([label.id])
  editor.deleteSelected()
  await settle()
  expect(inside()).toBe(0)
  const file = await exportFigFile(graph)
  const read = await parseFigFile(file.slice().buffer, { populate: 'all' })
  expect(read.getChildren(read.getPages()[0].id).map(({ name }) => name)).toEqual([
    'Button',
    'Card',
    'Shown'
  ])

  editor.undoAction()
  await settle()
  expect(inside()).toBe(1)
})

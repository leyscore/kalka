import { expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@kalka/core'
import { createEditor } from '@kalka/core/editor'

test('an instance pasted with layers of its component goes on showing the original', async () => {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const button = graph.createNode('COMPONENT', page, { name: 'Button', width: 80, height: 30 })
  graph.createNode('TEXT', button.id, { name: 'Label', text: 'Buy' })
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 200, height: 100 })
  const inner = graph.createInstance(button.id, card.id)
  const used = graph.createInstance(card.id, page)
  if (!inner || !used) throw new Error('No instance')

  editor.select([inner.id, used.id])
  const { snapshot } = await editor.prepareCopy()
  if (!snapshot) throw new Error('Nothing copied')
  editor.select([])
  await editor.pasteSnapshot(snapshot)
  const [loose, pasted] = [...editor.state.selectedIds]
  expect(graph.getNode(loose)?.componentId).toBe(button.id)
  const nested = graph.getChildren(pasted)[0]
  expect(nested.componentId).toBe(inner.id)
  expect(graph.getChildren(nested.id)[0]?.componentId).toBe(inner.childIds[0])

  graph.deleteNode(loose)
  const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer)
  const instances = [...reopened.getAllNodes()].filter(({ type }) => type === 'INSTANCE')
  expect(instances).toHaveLength(5)
})

import { expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import { exportFigFile, parseFigFile } from '@kalka/core/io'

// Agents can set `TRUNCATE`, the plugin API's word for a fixed box, which .fig files do not have.
test('a document with a text that cuts what does not fit can be saved as .fig', async () => {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const box = { name: 'Box', text: 'Cut', width: 40, height: 20 }
  graph.createNode('TEXT', page, { ...box, textAutoResize: 'TRUNCATE' })
  const component = graph.createNode('COMPONENT', page, { name: 'Card' })
  graph.createNode('TEXT', component.id, { text: 'Hug', textAutoResize: 'HEIGHT' })
  const instance = graph.createInstance(component.id, page, { name: 'Copy' })
  editor.updateNodeWithUndo(instance?.childIds[0] ?? '', { textAutoResize: 'TRUNCATE' })

  const file = await exportFigFile(graph)
  const saved = [...(await parseFigFile(file.slice().buffer, { populate: 'all' })).getAllNodes()]

  const copy = saved.find((node) => node.name === 'Copy')
  expect(saved.find((node) => node.name === 'Box')).toMatchObject({
    ...box,
    textAutoResize: 'NONE'
  })
  expect(saved.find((node) => node.parentId === copy?.id)?.textAutoResize).toBe('NONE')
})

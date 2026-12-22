import { expect, test } from 'bun:test'

import { bufferOf, draw, recordsIn } from '#core-tests/helpers/fig/file'

import { createEditor } from '@kalka/core/editor'
import { exportFigFile, parseFigFile, populateFigPage } from '@kalka/core/io/formats/fig'
import { materializeDocument, materializeFigArchive, parseFigBuffer } from '@kalka/fig'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { openReaderSession } from '#core/kiwi/fig/session/reader'

const onFirstPage = (graph: SceneGraph): SceneNode[] => graph.getChildren(graph.getPages()[0].id)

test('a file opened twice gives documents that share nothing', async () => {
  const file = bufferOf(
    await draw((graph, page) => graph.createNode('TEXT', page.id, { text: 'Hi' }))
  )
  const first = materializeFigArchive(file).graph
  const [greeting] = onFirstPage(first)
  expect(greeting.text).toBe('Hi')

  first.updateNode(greeting.id, { text: 'Bye' })
  const { nodeChanges, blobs } = parseFigBuffer(file)
  for (const again of [materializeFigArchive(file), materializeDocument(nodeChanges, blobs)])
    expect(onFirstPage(again.graph).map(({ text }) => text)).toEqual(['Hi'])
})

test('a component that lost its only layer is saved without it', async () => {
  const file = await draw((graph, page) => {
    const button = graph.createNode('COMPONENT', page.id, { name: 'Button' })
    graph.createNode('RECTANGLE', button.id, { name: 'Background' })
  })
  const session = openReaderSession(bufferOf(file), 'all')
  const [button] = onFirstPage(session.graph)
  session.graph.deleteNode(button.childIds[0])

  expect(session.checkpoint()).toBeDefined()
  const saved = [...recordsIn(await exportFigFile(session.graph)).values()].map(({ name }) => name)
  expect(saved).toContain('Button')
  expect(saved).not.toContain('Background')
})

test('a page added to a file whose pages are read when shown has nothing to read', async () => {
  const file = await draw((graph, page) => graph.createNode('RECTANGLE', page.id))
  const graph = await parseFigFile(bufferOf(file), { populate: 'none' })
  const added = graph.addPage('Ideas').id
  expect(populateFigPage(graph, added)).toBe(false)

  const editor = createEditor({ graph })
  await editor.switchPage(added)
  expect(editor.state.currentPageId).toBe(added)
})

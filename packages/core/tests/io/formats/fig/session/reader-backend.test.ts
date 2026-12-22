import { expect, test } from 'bun:test'

import { bufferOf, draw } from '#core-tests/helpers/fig/file'
import { add } from '#core-tests/helpers/sketch'

import { openReaderSession } from '#core/kiwi/fig/session/reader'

test('a reader opens a file at its first page, and reads another once', async () => {
  const file = await draw((graph) => {
    add(graph, 'TEXT', 'Title', { text: 'Hello' })
    add(graph, 'TEXT', 'Appendix', { text: 'More' }, graph.addPage('Annex'))
  })
  const { graph, populate } = openReaderSession(bufferOf(file), 'first-page')
  const texts = () =>
    graph.getPages().map(({ id }) => graph.getChildren(id).map(({ text }) => text))
  const annex = graph.getPages()[1].id
  expect(graph.figSchemaDeflated).not.toBeNull()
  expect(texts()).toEqual([['Hello'], []])

  expect(populate(annex).populated).toBe(true)
  expect(texts()).toEqual([['Hello'], ['More']])

  expect(populate(annex).populated).toBe(false)
  expect(() => populate('nowhere')).toThrow('Unknown graph page')
})

import { expect, test } from 'bun:test'

import { readFixtureArrayBuffer } from '#fig-tests/helpers/fig-fixtures'
import { documentOf, idOf, instanceOf, layer } from '#fig-tests/helpers/records'

import { createFigDocumentSession, materializeDocument } from '@kalka/fig'
import { createDefaultNode } from '@kalka/scene-graph/node-defaults'

function labelled() {
  const label = layer('TEXT', { textData: { characters: 'Label' } })
  const badge = layer('SYMBOL', {}, [label])
  return { label, badge, placed: instanceOf(badge) }
}

test('a layer has the GUID of its record as its id, and its copies in instances have others', () => {
  const { label, badge, placed } = labelled()
  const records = documentOf([badge, placed])
  const { graph } = materializeDocument(records)
  const [root, page] = records.map(({ guid }) => `${guid?.sessionID}:${guid?.localID}`)
  expect(graph.rootId).toBe(root)
  expect(graph.getPages().map(({ id }) => id)).toEqual([page])
  expect(graph.getNode(idOf(badge))?.type).toBe('COMPONENT')
  expect(graph.getNode(idOf(label))?.parentId).toBe(idOf(badge))
  expect(graph.getNode(idOf(placed))?.componentId).toBe(idOf(badge))
  const [copy, ...others] = graph.getChildren(idOf(placed))
  expect(others).toEqual([])
  expect(copy.text).toBe('Label')
  expect(copy.id).not.toBe(idOf(label))
})

test('an id is never given that a layer of a page still to be read will need', () => {
  // Ids are given from 0:1 on, which is where this page has its own.
  const early = (localID: number) => ({ guid: { sessionID: 0, localID } })
  const unread = [2, 3, 4].map((localID) => layer('RECTANGLE', early(localID)))
  const later = layer('CANVAS', { ...early(1), name: 'Later' }, unread)
  const { badge, placed } = labelled()
  const records = documentOf([badge, placed, later])
  const first = records.find(({ type }) => type === 'CANVAS')?.guid
  const { graph } = materializeDocument(records, [], {
    pageIds: new Set([`${first?.sessionID}:${first?.localID}`])
  })
  expect(graph.getNode(idOf(later))?.name).toBe('Later')
  expect(graph.getChildren(idOf(placed))).toHaveLength(1)
  expect(unread.map((each) => graph.getNode(idOf(each)))).toEqual([undefined, undefined, undefined])
})

// JavaScriptCore gives objects with the same keys, added in the same order, one shape. With others,
// each layer is a dictionary of its own, and WebKit took a fifth more memory to open a large file.
test('every layer read has the fields of a new one, in the same order', () => {
  const session = createFigDocumentSession(readFixtureArrayBuffer('gold-preview.fig'))
  for (const { id, internalOnly } of session.pages) if (!internalOnly) session.loadPage(id)
  const shapes = new Set(
    Array.from(session.graph.getAllNodes(), (node) => Object.keys(node).join(','))
  )
  const expected = createDefaultNode(() => 'node', 'FRAME')
  expect([...shapes]).toEqual([Object.keys(expected).join(',')])
})

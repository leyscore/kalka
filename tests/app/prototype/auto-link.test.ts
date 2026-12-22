import 'fake-indexeddb/auto'
import { expect, test } from 'bun:test'

import { frameReview, setFrameDevStatus } from '@kalka/scene-graph'

import { linkScreens } from '@/app/prototype/auto-link'

import { documentsPerTest } from '#tests/helpers/editor/stores'

const openDocument = documentsPerTest()

function twoScreens() {
  const store = openDocument()
  const { graph } = store
  const pageId = store.state.currentPageId
  const home = graph.createNode('FRAME', pageId, { name: 'Home', width: 1440, height: 900 })
  graph.createNode('FRAME', pageId, { name: 'Pricing', x: 1600, width: 1440, height: 900 })
  const link = graph.createNode('TEXT', home.id, { text: 'Pricing', fontSize: 14 })
  return { store, pageId, home, link }
}

test('linking on its own leaves a frame marked ready as it was approved', async () => {
  const { store, pageId, home, link } = twoScreens()
  setFrameDevStatus(store.graph, home.id, 'ready', 'Ana')

  expect(linkScreens(store, pageId, { keepApproved: true })).toEqual({ links: 0, flow: false })
  await Promise.resolve()

  expect(store.graph.getNode(link.id)?.reactions).toEqual([])
  expect(store.graph.getNode(home.id)?.prototypeStartingPoint).toBeFalsy()
  expect(frameReview(store.graph, home.id)?.status).toBe('ready')
})

test('linking on request still links layers in a ready frame', () => {
  const { store, pageId, home, link } = twoScreens()
  setFrameDevStatus(store.graph, home.id, 'ready', 'Ana')

  expect(linkScreens(store, pageId).links).toBe(1)
  expect(store.graph.getNode(link.id)?.reactions).toHaveLength(1)
})

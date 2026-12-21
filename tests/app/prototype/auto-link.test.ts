import 'fake-indexeddb/auto'
import { afterEach, expect, test } from 'bun:test'

import { frameReview, setFrameDevStatus } from '@kalka/scene-graph'

import { createEditorStore } from '@/app/editor/session/create'
import { linkScreens } from '@/app/prototype/auto-link'

const stores: ReturnType<typeof createEditorStore>[] = []
afterEach(() => {
  for (const store of stores.splice(0)) store.dispose()
})

function twoScreens() {
  const store = createEditorStore()
  stores.push(store)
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

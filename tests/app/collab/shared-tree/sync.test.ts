import { afterEach, describe, expect, test } from 'bun:test'

import { captureGraphCheckpoint, type SceneGraph } from '@kalka/scene-graph'

import { openSharedDocument, readPage } from '@/app/collab/shared-tree/fields'

import { getNodeOrThrow } from '#tests/helpers/assert'
import { closePairs, openPair, outlineOf } from '#tests/helpers/collab/pair'
import { createSyncedStores, settleGraphSync } from '#tests/helpers/collab/synced-stores'
import { connectYDocs } from '#tests/helpers/yjs'

const cleanUp: (() => void)[] = []
afterEach(() => {
  closePairs()
  for (const undo of cleanUp.splice(0)) undo()
})

describe('what one draws', () => {
  test('is where the other sees it, whoever draws', async () => {
    const { host, guest, page, layers } = await openPair('a b c')
    host.graph.reparentNode('b', 'a')
    expect(await layers()).toBe('a(b) c')
    host.graph.reorderChild('c', page, 0)
    expect(await layers()).toBe('c a(b)')
    for (const id of ['z', 'x', 'y']) guest.graph.createNode('FRAME', page, { id })
    expect(await layers()).toBe('c a(b) z x y')
  })

  test('is undone and done again for both', async () => {
    const { host, layers } = await openPair('a b c')
    host.reorderChildWithUndo('b', 'a', 0)
    expect(await layers()).toBe('a(b) c')
    host.undoAction()
    expect(await layers()).toBe('a b c')
    host.redoAction()
    expect(await layers()).toBe('a(b) c')
  })

  // Going back to a checkpoint puts parents and children in place without moving any layer.
  test('goes back for both when the document returns to a checkpoint', async () => {
    const { host, page, layers } = await openPair('a b c')
    const checkpoint = captureGraphCheckpoint(host.graph)
    host.graph.reparentNode('b', 'a')
    host.graph.reorderChild('c', page, 0)
    expect(await layers()).toBe('c a(b)')
    checkpoint.restore()
    expect(await layers()).toBe('a b c')
  })

  test('goes out as one message, however many layers it moves', async () => {
    const { host, hostDoc, layers } = await openPair('a b c d')
    let messages = 0
    hostDoc.on('update', () => messages++)
    host.reparentNodes(['b', 'c', 'd'], 'a')
    expect(await layers()).toBe('a(b c d)')
    expect(messages).toBe(1)
  })

  test('says which page a frame and the layers in it went to', async () => {
    const { host, guestDoc, layers } = await openPair('a(b(c)) d')
    const [first] = host.graph.getPages()
    host.graph.reparentNode('a', first.id)
    expect(await layers()).toBe('d')
    const { nodes } = openSharedDocument(guestDoc)
    const pages = ['a', 'b', 'c'].map((id) => readPage(nodes.get(id) ?? expect.unreachable()))
    expect(pages).toEqual([first.id, first.id, first.id])
  })
})

describe('coming into a room and leaving it', () => {
  function twoStores(options: Parameters<typeof createSyncedStores>[0] = {}) {
    const stores = createSyncedStores({ bindGraphEvents: true, ...options })
    cleanUp.push(stores.cleanup)
    return stores
  }
  const draw = (graph: SceneGraph) =>
    void graph.createNode('FRAME', graph.getPages()[0].id, { id: 'drawn' })
  const pagesOf = (graph: SceneGraph) => [graph.rootId, ...graph.getPages().map(({ id }) => id)]

  test('nothing is sent before someone shares', async () => {
    const { hostStore, hostDoc, peerStore } = twoStores()
    draw(hostStore.graph)
    await settleGraphSync()
    expect(hostDoc.getMap('nodes').size).toBe(0)
    expect(peerStore.graph.hasNode('drawn')).toBe(false)
  })

  test('someone who drew before the document came gets it as it is', async () => {
    const stores = twoStores({ connectImmediately: false })
    const { hostStore: host, peerStore: guest } = stores
    const pages = pagesOf(host.graph)
    draw(guest.graph)
    await settleGraphSync()
    stores.hostSync.syncAllNodesToYjs()
    cleanUp.unshift(connectYDocs(stores.hostDoc, stores.peerDoc))
    await settleGraphSync()
    expect([host, guest].map(({ graph }) => pagesOf(graph))).toEqual([pages, pages])
    expect(host.graph.hasNode('drawn')).toBe(false)
  })

  test('someone who undoes what they did before coming adds nothing to it', async () => {
    const { hostStore: host, peerStore: guest, hostSync } = twoStores()
    const [own] = guest.graph.getPages()
    const pages = pagesOf(host.graph)
    hostSync.syncAllNodesToYjs()
    await settleGraphSync()
    guest.graph.createNode('FRAME', own.id, { id: 'drawn' })
    await settleGraphSync()
    expect([host, guest].map(({ graph }) => pagesOf(graph))).toEqual([pages, pages])
    expect(host.graph.hasNode('drawn')).toBe(false)
  })

  test('the last thing drawn is sent, though its author leaves at once', async () => {
    const { hostStore, hostSync, peerStore } = twoStores({ bindGraphEvents: false })
    hostSync.syncAllNodesToYjs()
    const leave = hostSync.followEdits(hostSync.send)
    draw(hostStore.graph)
    leave()
    await settleGraphSync()
    const [page] = hostStore.graph.getPages()
    expect(getNodeOrThrow(peerStore.graph, 'drawn').parentId).toBe(page.id)
    expect(outlineOf(peerStore.graph, page.id)).toBe('drawn')
  })
})

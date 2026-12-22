import { describe, expect, spyOn, test } from 'bun:test'

import { create as seededRandom } from 'lib0/prng'
import * as Y from 'yjs'
import { TestConnector } from 'yjs/testHelper'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { nodeVisualBounds } from '@kalka/scene-graph/geometry'

import { getNodeOrThrow } from '#tests/helpers/assert'
import { withSyncedStores, type SyncedStores } from '#tests/helpers/collab/synced-stores'

/** Draws a layer on the host's page. */
function draw({ hostStore }: SyncedStores, props: Partial<SceneNode> = {}) {
  const [page] = hostStore.graph.getPages()
  return hostStore.graph.createNode('RECTANGLE', page.id, { width: 80, height: 60, ...props })
}

/** Runs `edits` and tells the size of each update it writes to a shared document. */
function updatesDuring(document: Y.Doc, edits: () => void): number[] {
  const sizes: number[] = []
  const count = (update: Uint8Array) => sizes.push(update.byteLength)
  document.on('update', count)
  edits()
  document.off('update', count)
  return sizes
}

const centerOf = (graph: SceneGraph) => (id: string) => {
  const { x, y } = getNodeOrThrow(graph, id)
  return { x, y }
}

describe('a document shared in a room', () => {
  test('is whole for someone who arrives later, with each layer once', async () => {
    await withSyncedStores(
      (room) => {
        const layer = draw(room)
        room.hostSync.syncAllNodesToYjs()
        Y.applyUpdate(room.peerDoc, Y.encodeStateAsUpdate(room.hostDoc))

        const { graph } = room.peerStore
        const [page] = room.hostStore.graph.getPages()
        expect(graph.getPages().map(({ id }) => id)).toContain(page.id)
        const arrived = getNodeOrThrow(graph, layer.id)
        expect(arrived).toMatchObject({ type: 'RECTANGLE', parentId: page.id, width: 80 })
        expect(getNodeOrThrow(graph, page.id).childIds).toEqual([layer.id])
        expect(nodeVisualBounds(arrived, centerOf(graph))).toEqual({
          minX: 0,
          minY: 0,
          maxX: 80,
          maxY: 60
        })
      },
      { connectImmediately: false }
    )
  })

  test('opens on its page', async () => {
    await withSyncedStores(async (room) => {
      const { hostStore, peerStore, hostSync } = room
      const opened = new Promise<void>((resolve) => {
        peerStore.onEditorEvent('page:changed', () => resolve())
      })
      const layer = draw(room)
      hostSync.syncAllNodesToYjs()
      expect(peerStore.graph.rootId).toBe(hostStore.graph.rootId)
      expect(peerStore.graph.hasNode(layer.id)).toBe(true)
      await opened
      expect(peerStore.state.currentPageId).toBe(hostStore.graph.getPages()[0].id)
    })
  })

  test('opens its page once, and says so when it cannot', async () => {
    await withSyncedStores(async (room) => {
      const opening = Promise.withResolvers<undefined>()
      const open = spyOn(room.peerStore, 'switchPage').mockReturnValue(opening.promise)
      const said = spyOn(console, 'error').mockImplementation(() => undefined)
      try {
        const layer = draw(room)
        room.hostSync.syncAllNodesToYjs()
        // More arrives while the page opens.
        room.hostSync.syncNodeToYjs(layer.id)
        expect(open).toHaveBeenCalledTimes(1)

        const problem = new Error('Fonts are missing')
        opening.reject(problem)
        await Bun.sleep(0)
        expect(said.mock.calls).toEqual([['[Collab] Failed to switch to a synced page:', problem]])
      } finally {
        open.mockRestore()
        said.mockRestore()
      }
    })
  })

  test('takes edits from everyone', async () => {
    await withSyncedStores((room) => {
      const { hostStore, peerStore, hostSync, peerSync } = room
      hostSync.syncAllNodesToYjs()
      const layer = draw(room)
      hostSync.syncNodeToYjs(layer.id)
      const { parentId } = getNodeOrThrow(peerStore.graph, layer.id)
      expect(parentId).toBe(layer.parentId)
      expect(peerStore.graph.getChildren(parentId ?? '')).toHaveLength(1)

      peerStore.graph.updateNode(layer.id, { x: 42, y: 24 })
      peerSync.syncNodeToYjs(layer.id)
      expect(getNodeOrThrow(hostStore.graph, layer.id)).toMatchObject({ x: 42, y: 24 })
    })
  })

  test('brings its pictures along', async () => {
    await withSyncedStores((room) => {
      const color = { r: 0, g: 0, b: 0, a: 1 }
      const photo = draw(room, {
        fills: [{ type: 'IMAGE', color, opacity: 1, visible: true, imageHash: 'photo' }]
      })
      room.hostStore.graph.images.set('photo', Uint8Array.of(9, 8, 7))
      room.hostSync.syncAllNodesToYjs()
      room.hostSync.syncNodeToYjs(photo.id)
      expect(room.peerStore.graph.images.get('photo')).toEqual(Uint8Array.of(9, 8, 7))
    })
  })
})

describe('what travels between the people of a room', () => {
  test('is nothing while nothing changes', async () => {
    await withSyncedStores((room) => {
      const layer = draw(room)
      room.hostSync.syncNodeToYjs(layer.id)
      const updates = updatesDuring(room.hostDoc, () => {
        for (let again = 0; again < 20; again++) room.hostSync.syncNodeToYjs(layer.id)
      })
      expect(updates).toEqual([])
    })
  })

  test('is only the position while a layer is dragged, and nothing comes back', async () => {
    await withSyncedStores((room) => {
      const { hostStore, peerStore, hostSync, hostDoc, peerDoc } = room
      const layer = draw(room)
      hostSync.syncAllNodesToYjs()
      hostSync.syncNodeToYjs(layer.id)

      let sent: number[] = []
      const received = updatesDuring(peerDoc, () => {
        sent = updatesDuring(hostDoc, () => {
          for (let x = 1; x <= 100; x++) {
            hostStore.graph.updateNode(layer.id, { x })
            hostSync.syncNodeToYjs(layer.id)
          }
        })
      })
      expect(getNodeOrThrow(peerStore.graph, layer.id).x).toBe(100)
      expect([sent.length, received.length]).toEqual([100, 100])
      // The first move also marks the position as edited by hand.
      expect(Math.max(...sent.slice(1))).toBeLessThan(80)
      expect(sent[0]).toBeLessThan(400)
    })
  })

  test('meets when someone comes back after both have edited', async () => {
    const network = new TestConnector(seededRandom(7))
    const hostDoc = network.createY(1)
    const peerDoc = network.createY(2)
    network.syncAll()
    await withSyncedStores(
      (room) => {
        const { hostStore, peerStore, hostSync, peerSync } = room
        const layer = draw(room)
        hostSync.syncAllNodesToYjs()
        network.flushAllMessages()

        hostDoc.disconnect()
        hostStore.graph.updateNode(layer.id, { x: 42 })
        hostSync.syncNodeToYjs(layer.id)
        peerStore.graph.updateNode(layer.id, { y: 24 })
        peerSync.syncNodeToYjs(layer.id)
        expect(getNodeOrThrow(peerStore.graph, layer.id).x).not.toBe(42)

        hostDoc.connect()
        expect(network.flushAllMessages()).toBe(true)
        for (const { graph } of [hostStore, peerStore])
          expect(getNodeOrThrow(graph, layer.id)).toMatchObject({ x: 42, y: 24 })
        expect(Y.encodeStateVector(hostDoc)).toEqual(Y.encodeStateVector(peerDoc))
      },
      { hostDoc, peerDoc, connectImmediately: false }
    )
  })
})

import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import * as Y from 'yjs'

import { SceneGraph } from '@kalka/scene-graph'

import { syncEncodedNodeToYMap } from '@/app/collab/node-codec'
import {
  claimRoot,
  openSharedDocument,
  readOrderKey,
  readPage,
  readParentEntries,
  readRoot,
  TREE_FORMAT,
  type SharedDocument
} from '@/app/collab/shared-tree/fields'
import { migrateLegacyLayers } from '@/app/collab/shared-tree/migration'

import { drawOutline, outlineOf } from '#tests/helpers/collab/pair'
import {
  createSyncedStores,
  settleGraphSync,
  type SyncedStores
} from '#tests/helpers/collab/synced-stores'
import { connectYDocs } from '#tests/helpers/yjs'

const LAYERS = 'z a(c b(d)) y'

/** A room saved by the first version, where each layer listed its children and named its parent. */
function savedRoom() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  drawOutline(graph, page, LAYERS)
  const ydoc = new Y.Doc()
  const { nodes } = openSharedDocument(ydoc)
  for (const node of graph.getAllNodes()) {
    const layer = new Y.Map<unknown>()
    nodes.set(node.id, layer)
    syncEncodedNodeToYMap(node, layer)
    layer.set('parentId', node.parentId)
    layer.set('childIds', [...node.childIds])
  }
  return { root: graph.rootId, page, bytes: Y.encodeStateAsUpdate(ydoc) }
}

/** What a document says of where each layer is. */
const placesIn = ({ nodes }: SharedDocument) =>
  Object.fromEntries(
    Array.from(nodes, ([id, layer]) => [
      id,
      {
        parents: Object.fromEntries(readParentEntries(layer) ?? []),
        page: readPage(layer),
        orderKey: readOrderKey(layer),
        old: ['parentId', 'childIds'].filter((field) => layer.has(field))
      }
    ])
  )

describe('a room of the first version', () => {
  const saved = savedRoom()
  let stores: SyncedStores
  let disconnect: (() => void) | undefined
  beforeEach(() => {
    stores = createSyncedStores({ connectImmediately: false, bindGraphEvents: true })
  })
  afterEach(() => {
    disconnect?.()
    disconnect = undefined
    stores.cleanup()
  })
  const layersSeen = () =>
    [stores.hostStore, stores.peerStore].map(({ graph }) => outlineOf(graph, saved.page))

  test('opens with its layers in place, and is saved as rooms are now', () => {
    Y.applyUpdate(stores.hostDoc, saved.bytes)
    const { graph } = stores.hostStore
    expect(graph.rootId).toBe(saved.root)
    expect(outlineOf(graph, saved.page)).toBe(LAYERS)

    const document = openSharedDocument(stores.hostDoc)
    expect(readRoot(document.meta)).toBe(saved.root)
    expect(document.meta.get('treeFormat')).toBe(TREE_FORMAT)
    const places = placesIn(document)
    expect(Object.values(places).flatMap(({ old }) => old)).toEqual([])
    expect(places).toMatchObject({
      [saved.root]: { parents: {}, page: undefined },
      [saved.page]: { parents: { [saved.root]: 0 }, page: undefined },
      a: { parents: { [saved.page]: 0 }, page: saved.page },
      d: { parents: { b: 0 }, page: saved.page }
    })
    const [first = '', second = ''] = [places.c.orderKey, places.b.orderKey]
    expect(first < second).toBe(true)
  })

  test('is converted the same by two who open it at once', async () => {
    for (const ydoc of [stores.hostDoc, stores.peerDoc]) Y.applyUpdate(ydoc, saved.bytes)
    const [ours, theirs] = [stores.hostDoc, stores.peerDoc].map(openSharedDocument)
    expect(placesIn(theirs)).toEqual(placesIn(ours))
    disconnect = connectYDocs(stores.hostDoc, stores.peerDoc)
    await settleGraphSync()
    expect(layersSeen()).toEqual([LAYERS, LAYERS])
  })

  test('is drawn in like any other from then on', async () => {
    disconnect = connectYDocs(stores.hostDoc, stores.peerDoc)
    Y.applyUpdate(stores.hostDoc, saved.bytes)
    stores.hostStore.graph.reparentNode('z', 'a')
    await settleGraphSync()
    expect(layersSeen()).toEqual(['a(c b(d) z) y', 'a(c b(d) z) y'])
  })

  test('keeps the document someone shared into it since', () => {
    const document = openSharedDocument(new Y.Doc())
    claimRoot(document.meta, 'shared-since')
    Y.applyUpdate(document.ydoc, saved.bytes)
    migrateLegacyLayers(document, document.nodes.keys())
    expect(readRoot(document.meta)).toBe('shared-since')
  })

  test('is converted once: doing it again writes nothing', () => {
    const document = openSharedDocument(new Y.Doc())
    Y.applyUpdate(document.ydoc, saved.bytes)
    let writes = 0
    document.ydoc.on('update', () => writes++)
    migrateLegacyLayers(document, document.nodes.keys())
    migrateLegacyLayers(document, document.nodes.keys())
    expect(writes).toBe(1)
  })
})

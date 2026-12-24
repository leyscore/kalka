import { expect } from 'bun:test'

import * as Y from 'yjs'

import { SceneGraph } from '@kalka/scene-graph'

import { mirrorDocument } from '@/app/collab/graph-mirror'
import { createLocalEdit } from '@/app/collab/shared-tree/edit'
import { openSharedDocument } from '@/app/collab/shared-tree/fields'
import { createEditorStore } from '@/app/editor/session'

import { getNodeOrThrow } from '#tests/helpers/assert'
import { connectYDocs } from '#tests/helpers/yjs'

export interface SyncedStoreOptions {
  /** The shared documents to start from; empty ones otherwise. */
  hostDoc?: Y.Doc
  peerDoc?: Y.Doc
  /** False to leave the two apart, for the test to connect them. */
  connectImmediately?: boolean
  /** Whether edits are shared as they are made, as they are in a room. */
  bindGraphEvents?: boolean
}

/** One side of a room: an editor whose document is mirrored in a shared one, with no connection. */
function openSide(doc: Y.Doc, followsEdits: boolean) {
  const store = createEditorStore(new SceneGraph())
  const mirror = mirrorDocument({ store, document: openSharedDocument(doc) })
  const stopFollowing = followsEdits ? mirror.followEdits(mirror.send) : undefined
  const sync = {
    ...mirror,
    syncAllNodesToYjs: mirror.share,
    syncNodeToYjs: (id: string) => mirror.send(createLocalEdit([id]))
  }
  const close = () => {
    stopFollowing?.()
    store.preparationController.dispose()
    doc.destroy()
  }
  return { store, sync, close }
}

/** Two editors on one shared document, the host's and a peer's. */
export function createSyncedStores({
  hostDoc = new Y.Doc(),
  peerDoc = new Y.Doc(),
  connectImmediately = true,
  bindGraphEvents = false
}: SyncedStoreOptions = {}) {
  const host = openSide(hostDoc, bindGraphEvents)
  const peer = openSide(peerDoc, bindGraphEvents)
  const disconnectYDocs = connectImmediately ? connectYDocs(hostDoc, peerDoc) : undefined
  const cleanup = () => {
    disconnectYDocs?.()
    host.close()
    peer.close()
  }
  return {
    hostDoc,
    hostStore: host.store,
    hostSync: host.sync,
    peerDoc,
    peerStore: peer.store,
    peerSync: peer.sync,
    disconnectYDocs,
    cleanup
  }
}

export type SyncedStores = ReturnType<typeof createSyncedStores>

/** Runs a test on two synced editors and closes them, whether it passes or not. */
export async function withSyncedStores(
  run: (stores: SyncedStores) => void | Promise<void>,
  options?: SyncedStoreOptions
): Promise<void> {
  const stores = createSyncedStores(options)
  try {
    await run(stores)
  } finally {
    stores.cleanup()
  }
}

/** Waits for an edit to be shared, which happens just after the code that made it. */
export const settleGraphSync = (): Promise<void> => Promise.resolve()

/**
 * Expects both sides to have the same layers under `rootIds`, each in one place only and in the
 * parent that lists it. Gives the ids of those layers.
 */
export function expectSameLayerTree(
  { hostStore, peerStore }: SyncedStores,
  rootIds: string[]
): Set<string> {
  const seen = new Set<string>()
  const compare = (id: string, parentId?: string) => {
    expect(seen).not.toContain(id)
    seen.add(id)
    const [mine, theirs] = [hostStore, peerStore].map(({ graph }) => getNodeOrThrow(graph, id))
    if (parentId !== undefined) expect(mine.parentId).toBe(parentId)
    expect([theirs.parentId, theirs.childIds]).toEqual([mine.parentId, mine.childIds])
    for (const childId of mine.childIds) compare(childId, id)
  }
  for (const id of rootIds) compare(id)
  return seen
}

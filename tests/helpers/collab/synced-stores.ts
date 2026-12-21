import { expect } from 'bun:test'

import * as Y from 'yjs'

import { SceneGraph } from '@kalka/scene-graph'

import { mirrorDocument } from '@/app/collab/graph-mirror'
import { createLocalEdit } from '@/app/collab/shared-tree/edit'
import { openSharedDocument } from '@/app/collab/shared-tree/fields'
import { createEditorStore, type EditorStore } from '@/app/editor/session'

import { getNodeOrThrow } from '#tests/helpers/assert'
import { connectYDocs } from '#tests/helpers/yjs'

/** Host and peer editor stores whose Yjs documents sync through the app's collab code. */
export type SyncedStores = ReturnType<typeof createSyncedStores>

export type SyncedStoreOptions = {
  hostDoc?: Y.Doc
  peerDoc?: Y.Doc
  connectImmediately?: boolean
  /** Sync local graph edits to Yjs through graph events, as a collab session does. */
  bindGraphEvents?: boolean
}

/** A store's side of a room, without its connection: the mirror a collab session opens. */
function syncStore(store: EditorStore, ydoc: Y.Doc) {
  const mirror = mirrorDocument({ store, document: openSharedDocument(ydoc) })
  return {
    ...mirror,
    syncAllNodesToYjs: mirror.share,
    syncNodeToYjs: (nodeId: string) => mirror.send(createLocalEdit([nodeId]))
  }
}

export function createSyncedStores(options: SyncedStoreOptions = {}) {
  const hostStore = createEditorStore(new SceneGraph())
  const peerStore = createEditorStore(new SceneGraph())
  const hostDoc = options.hostDoc ?? new Y.Doc()
  const peerDoc = options.peerDoc ?? new Y.Doc()
  const hostSync = syncStore(hostStore, hostDoc)
  const peerSync = syncStore(peerStore, peerDoc)
  const stopFollowing = options.bindGraphEvents
    ? [hostSync.followEdits(hostSync.send), peerSync.followEdits(peerSync.send)]
    : []

  const disconnectYDocs =
    options.connectImmediately === false ? undefined : connectYDocs(hostDoc, peerDoc)

  return {
    hostStore,
    peerStore,
    hostSync,
    peerSync,
    hostDoc,
    peerDoc,
    disconnectYDocs,
    cleanup: () => {
      for (const stop of stopFollowing) stop()
      hostStore.preparationController.dispose()
      peerStore.preparationController.dispose()
      disconnectYDocs?.()
      hostDoc.destroy()
      peerDoc.destroy()
    }
  }
}

export async function withSyncedStores(
  run: (stores: SyncedStores) => void | Promise<void>,
  options: SyncedStoreOptions = {}
) {
  const stores = createSyncedStores(options)
  try {
    await run(stores)
  } finally {
    stores.cleanup()
  }
}

/** Lets the sync a local edit schedules after its graph events run. */
export async function settleGraphSync() {
  await Promise.resolve()
}

/**
 * Both peers hold the same acyclic tree under `rootIds`, and every layer in it sits in its parent's
 * `childIds`. Returns the layers the tree reaches.
 */
export function expectSameLayerTree(
  { hostStore, peerStore }: SyncedStores,
  rootIds: string[]
): Set<string> {
  const host = hostStore.graph
  const peer = peerStore.graph
  const visited = new Set<string>()
  const pending = [...rootIds]
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    expect(visited.has(id)).toBe(false)
    visited.add(id)
    const hostNode = getNodeOrThrow(host, id)
    const peerNode = getNodeOrThrow(peer, id)
    expect(peerNode.parentId).toBe(hostNode.parentId)
    expect(peerNode.childIds).toEqual(hostNode.childIds)
    for (const childId of hostNode.childIds) {
      expect(getNodeOrThrow(host, childId).parentId).toBe(id)
      pending.push(childId)
    }
  }
  return visited
}

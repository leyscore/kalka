import { expect } from 'bun:test'

import type { SceneGraph } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/session'

import { getNodeOrThrow } from '#tests/helpers/assert'
import {
  createSyncedStores,
  settleGraphSync,
  type SyncedStoreOptions
} from '#tests/helpers/collab/synced-stores'
import { connectYDocs } from '#tests/helpers/yjs'

/**
 * The layers in one, as `frame(first second(inner)) last`. Reading it also checks that a layer
 * is in the parent it says it is in, which a loop could not pass.
 */
export function outlineOf(graph: SceneGraph, parentId: string): string {
  return getNodeOrThrow(graph, parentId)
    .childIds.map((id) => {
      const { parentId: said, childIds } = getNodeOrThrow(graph, id)
      expect(said).toBe(parentId)
      return childIds.length > 0 ? `${id}(${outlineOf(graph, id)})` : id
    })
    .join(' ')
}

/** Adds the frames of an outline, each with its name in it for ID. */
export function drawOutline(graph: SceneGraph, pageId: string, outline: string): void {
  const parents = [pageId]
  let last = pageId
  for (const [part] of outline.matchAll(/[^\s()]+|[()]/g)) {
    if (part === '(') parents.push(last)
    else if (part === ')') parents.pop()
    else last = graph.createNode('FRAME', parents[parents.length - 1], { id: part }).id
  }
}

const open: (() => void)[] = []

/** For a test file's `afterEach`. */
export function closePairs(): void {
  for (const close of open.splice(0)) close()
}

/**
 * Two editors of one shared document, whose second page has the frames of `outline`. Whatever is
 * drawn in one reaches the other, except while they are apart.
 */
export async function openPair(outline = '', options: SyncedStoreOptions = {}) {
  const stores = createSyncedStores({ bindGraphEvents: true, ...options })
  const { hostStore: host, peerStore: guest, hostDoc, peerDoc } = stores
  let connected: (() => void) | undefined = stores.disconnectYDocs
  open.push(() => {
    connected?.()
    stores.cleanup()
  })
  const page = host.graph.addPage('Second').id
  drawOutline(host.graph, page, outline)
  stores.hostSync.syncAllNodesToYjs()
  await settleGraphSync()

  return {
    host,
    guest,
    hostDoc,
    page,
    guestDoc: peerDoc,
    /** Sends what was drawn, and gives the layers both then have. */
    async layers(): Promise<string> {
      await settleGraphSync()
      const [ours, theirs] = [host, guest].map(({ graph }) => outlineOf(graph, page))
      expect(theirs).toBe(ours)
      return ours
    },
    /** Lets each draw without seeing the other, then brings what they drew together. */
    async apart(ours: (store: EditorStore) => void, theirs: (store: EditorStore) => void) {
      connected?.()
      ours(host)
      theirs(guest)
      await settleGraphSync()
      connected = connectYDocs(hostDoc, peerDoc)
    }
  }
}

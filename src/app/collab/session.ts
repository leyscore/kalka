import { useIntervalFn } from '@vueuse/core'
import { computed, ref, shallowRef, watch, type ComputedRef, type Ref } from 'vue'
import { IndexeddbPersistence } from 'y-indexeddb'
import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'

import { shareAgentPreviews } from '@/app/collab/agent-preview'
import { useAvatar } from '@/app/collab/avatar'
import { buildRemotePeers } from '@/app/collab/awareness'
import { mirrorDocument } from '@/app/collab/graph-mirror'
import { useCollabIdentity } from '@/app/collab/identity'
import { publishLocalAgents } from '@/app/collab/local-awareness'
import { connectCollabRoom } from '@/app/collab/room/connection'
import { deriveRoomStatus, type RoomStatus } from '@/app/collab/room/status'
import { serverAccount } from '@/app/collab/server/account'
import {
  openServerSession,
  type ServerRoomServices,
  type ServerSession
} from '@/app/collab/server/session'
import {
  openSharedDocument,
  readRoomName,
  readRoot,
  TREE_FORMAT,
  writeRoomName
} from '@/app/collab/shared-tree/fields'
import type { JoinCollabRoom } from '@/app/collab/transport'
import { isServerTransport, type ServerRole } from '@/app/collab/transport/server'
import type { RemotePeer } from '@/app/collab/types'
import { bindVariableSync } from '@/app/collab/variables'
import type { EditorStore } from '@/app/editor/active-store'
import { recordPeerActivity } from '@/app/presence/activity'
import { setPeers } from '@/app/presence/registry'
import { ROOM_STATUS_TICK_MS, ROOM_UNREACHABLE_MS } from '@/constants'

/** A room and the tab it is live in. */
interface RoomInTab {
  readonly roomId: string
  readonly store: EditorStore
  /** Whether the tab opened someone's document, rather than putting its own into the room. */
  readonly joined: boolean
}

/** Connects one tab to one room for as long as the tab stays in it. */
export interface RoomSession extends RoomInTab {
  readonly status: ComputedRef<RoomStatus>
  /** Everyone else who is there. */
  readonly peers: Readonly<Ref<RemotePeer[]>>
  /** Whether the tab shows the room's document, received from a peer or the saved copy. */
  readonly hasDocument: Readonly<Ref<boolean>>
  /**
   * What a Kalka server lets this person do in the room, which can be less than their account
   * allows when the file is shared to view. Null until the server answers, and in a live room,
   * where everyone may edit.
   */
  readonly serverRole: Readonly<Ref<ServerRole | null>>
  updateCursor(x: number, y: number, pageId: string): void
  updateSelection(ids: string[]): void
  /** Fills an empty room with everything this tab holds, including its root layer's id. */
  shareDocument(): void
  /** Leaves the room for good. */
  dispose(): void
}

/** The copy of a room this device keeps, so the room opens before anyone else is online. */
export interface RoomSavedCopy {
  whenSynced: Promise<unknown>
  destroy(): unknown
}

/** The server services apply to a room on a Kalka server, and are ignored in a live one. */
export interface RoomSessionOptions extends RoomInTab, ServerRoomServices {
  joinRoom?: JoinCollabRoom
  openSavedCopy?: (roomId: string, ydoc: Y.Doc) => RoomSavedCopy
  /** How long to try to reach the service that introduces peers before saying it cannot be. */
  unreachableMs?: number
  /** How often to look at the connection while the tab waits for the file. */
  tickMs?: number
}

const openIndexedDBCopy = (roomId: string, ydoc: Y.Doc): RoomSavedCopy =>
  new IndexeddbPersistence(`op-room-${roomId}`, ydoc)

export function openRoomSession({
  roomId,
  store,
  joined,
  joinRoom,
  openSavedCopy = openIndexedDBCopy,
  unreachableMs = ROOM_UNREACHABLE_MS,
  tickMs = ROOM_STATUS_TICK_MS,
  ...serverServices
}: RoomSessionOptions): RoomSession {
  const identity = useCollabIdentity()
  const avatar = useAvatar()
  const ydoc = new Y.Doc()
  const awareness = new Awareness(ydoc)
  const document = openSharedDocument(ydoc)
  const { meta } = document
  const savedCopy = openSavedCopy(roomId, ydoc)

  const peers = shallowRef<RemotePeer[]>([])
  const hasDocument = ref(false)
  const savedCopyLoaded = ref(false)
  let server: ServerSession | null = null
  let disposed = false

  const mirror = mirrorDocument({
    store,
    document,
    onReceived() {
      refreshDocument()
      server?.documentChanged()
    }
  })

  /** Whether the room's document is the one on screen, and what everyone in it calls it. */
  function refreshDocument() {
    if (disposed) return
    hasDocument.value = readRoot(meta) === store.graph.rootId
    // Someone who joins waits for a person who has the file, so everyone says whether they do.
    if (awareness.getLocalState()?.hasFile !== hasDocument.value) {
      awareness.setLocalStateField('hasFile', hasDocument.value)
    }
    if (!hasDocument.value) return
    const name = readRoomName(meta)
    if (name && store.state.documentName !== name) store.state.documentName = name
    server?.documentReady()
  }

  function refreshPeers() {
    const present = buildRemotePeers(awareness.getStates(), awareness.clientID)
    peers.value = present
    setPeers(store, present)
    recordPeerActivity(store, present)
  }

  meta.observe(refreshDocument)
  awareness.on('change', refreshPeers)

  const connection = connectCollabRoom({
    roomId,
    ydoc,
    awareness,
    updatePeersList: refreshPeers,
    joinRoom
  })
  const { room } = connection
  const serverRoom = isServerTransport(room) ? room : null

  /** On a server, people go by their account's name, whatever name they use in live rooms. */
  const personName = () => (serverRoom && serverAccount.value?.user.name) || identity.name.value

  function announce() {
    awareness.setLocalStateField('user', {
      name: personName(),
      color: identity.color,
      avatar: avatar.seed.value
    })
    awareness.setLocalStateField('treeFormat', TREE_FORMAT)
  }
  announce()

  const variables = bindVariableSync({
    store,
    ydoc,
    yvariables: ydoc.getMap('variables'),
    ycollections: ydoc.getMap('collections')
  })

  function shareDocument() {
    mirror.share()
    variables.share()
    writeRoomName(meta, store.state.documentName)
    refreshDocument()
    void shareOtherPages()
  }

  /**
   * Loads the pages still in the `.fig` the document was opened from, which the room receives as
   * they come: the others have no file to read them from, and would find them empty.
   */
  async function shareOtherPages() {
    try {
      for (const { id } of store.graph.getPages()) {
        if (disposed) return
        await store.loadPageNodes(id)
      }
    } catch (error) {
      console.warn('[Collab] Could not load the pages of the shared document', error)
    }
  }

  if (serverRoom) {
    server = openServerSession({
      ...serverServices,
      roomId,
      store,
      room: serverRoom,
      document,
      mirror,
      hasDocument,
      savedCopyLoaded: savedCopy.whenSynced,
      sendUpdate: connection.sendYjsUpdate,
      shareDocument,
      sendVariables: variables.send,
      personName
    })
  }

  const reach = watchConnection(
    () => room.signalingConnected(),
    tickMs,
    () => hasDocument.value
  )
  const status = computed(() =>
    deriveRoomStatus({
      ...reach.waited.value,
      hasDocument: hasDocument.value,
      savedCopyLoaded: savedCopyLoaded.value,
      discoveryMs: room.discoveryMs,
      unreachableMs,
      peerCount: peers.value.length,
      peersWithFile: peers.value.filter(({ hasFile }) => hasFile).length,
      server: server?.state.value
    })
  )

  const stops = [
    // First, while everything else still runs: it sends the edit made just before leaving.
    mirror.followEdits((edit) => {
      if (!server?.putBack(edit)) mirror.send(edit)
    }),
    () => variables.dispose(),
    () => {
      disposed = true
    },
    reach.stop,
    watch([identity.name, serverAccount, avatar.seed], announce),
    watch(
      () => store.state.documentName,
      (name) => {
        if (!hasDocument.value || !name || readRoomName(meta) === name) return
        if (!server || server.rename(name)) writeRoomName(meta, name)
      }
    ),
    store.onEditorEvent('viewport:changed', ({ zoom }) => {
      const cursor: unknown = awareness.getLocalState()?.cursor
      if (cursor) awareness.setLocalStateField('cursor', { ...cursor, zoom })
    }),
    publishLocalAgents(store, awareness, identity.color),
    shareAgentPreviews(store, connection),
    () => server?.dispose(),
    () => meta.unobserve(refreshDocument),
    () => mirror.stop(),
    // Closing the awareness reports everyone gone, which nothing here should react to any more.
    () => awareness.off('change', refreshPeers)
  ]

  async function openSaved() {
    await savedCopy.whenSynced
    savedCopyLoaded.value = true
    refreshDocument()
  }
  void openSaved()

  return {
    roomId,
    store,
    joined,
    status,
    peers,
    hasDocument,
    serverRole: computed(() => server?.role.value ?? null),
    updateCursor: (x, y, pageId) =>
      awareness.setLocalStateField('cursor', { x, y, pageId, zoom: store.state.zoom }),
    updateSelection: (ids) => awareness.setLocalStateField('selection', ids),
    shareDocument,
    dispose() {
      if (disposed) return
      for (const stop of stops) stop()
      void room.leave()
      setPeers(store, [])
      peers.value = []
      // The document last: the other two still listen to it as they close.
      for (const part of [awareness, savedCopy, ydoc]) void part.destroy()
    }
  }
}

/**
 * How long the tab has been open, and connected to the service that introduces peers. Such a
 * service reports nothing by itself, so it is asked every `tickMs` until the file is `arrived`.
 */
function watchConnection(isConnected: () => boolean, tickMs: number, arrived: () => boolean) {
  const openedAt = Date.now()
  let connectedAt: number | null = null

  function look() {
    const now = Date.now()
    connectedAt = isConnected() ? (connectedAt ?? now) : null
    return {
      openFor: now - openedAt,
      connectedFor: connectedAt === null ? null : now - connectedAt
    }
  }

  const waited = shallowRef(look())
  const timer = useIntervalFn(() => {
    if (!arrived()) waited.value = look()
  }, tickMs)
  return { waited, stop: timer.pause }
}

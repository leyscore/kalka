import { deflateSync, Inflate } from 'fflate'
import { createDecoder, readVarString, readVarUint } from 'lib0/decoding'
import {
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
  type Awareness
} from 'y-protocols/awareness'
import * as Y from 'yjs'

import { joinCollabRoom, type JoinCollabRoom } from '@/app/collab/transport'
import { concatBytes } from '@/app/collab/transport/server-protocol'
import type { CollabRoomTransport } from '@/app/collab/transport/types'
import { MAX_COLLAB_MESSAGE_BYTES } from '@/constants'

export interface CollabRoomOptions {
  roomId: string
  ydoc: Y.Doc
  awareness: Awareness
  /** Runs when a peer left, after what it showed is gone. */
  updatePeersList: () => void
  joinRoom?: JoinCollabRoom
  /** The most a peer's update may decode to; tests lower it. */
  maxMessageBytes?: number
}

export interface CollabRoomConnection {
  room: CollabRoomTransport
  /** Sends a document update to everyone in the room. */
  sendYjsUpdate: (update: Uint8Array) => void
  /** Tells when a peer leaves the room; returns the stop. */
  onPeerLeave: (handler: (peerId: string) => void) => () => void
}

/** The origin of changes from peers, which are not sent back to them. */
const REMOTE = 'remote'
const PEER_LEFT = 'peer-left'

/**
 * Joins a room and keeps the document and the awareness in step with everyone in it.
 *
 * Two peers that meet send each other what they have, as a state vector, and each answers with
 * what the other lacks. That answer can be a whole document, whose layers repeat the same field
 * names, so it travels deflated: with Yjs's V2 encoding, about a twelfth of the size. Edits after
 * that are small and frequent, and travel as they are.
 */
export function connectCollabRoom({
  roomId,
  ydoc,
  awareness,
  updatePeersList,
  joinRoom = joinCollabRoom,
  maxMessageBytes = MAX_COLLAB_MESSAGE_BYTES
}: CollabRoomOptions): CollabRoomConnection {
  const room = joinRoom(roomId)
  /** Which awareness entries came from each peer, to drop them when it leaves. */
  const clientsOf = new Map<string, number[]>()
  /** A transport takes a single leave handler, which these share. */
  const leaveHandlers = new Set<(peerId: string) => void>()

  /**
   * Applies a peer's update. One that would take too much memory is dropped with a warning. One
   * that cannot be read is from another version of Kalka or a broken peer; it returns false.
   */
  function receive(peerId: string, readUpdate: () => Uint8Array | null): boolean {
    try {
      const update = readUpdate()
      if (update) Y.applyUpdateV2(ydoc, update, REMOTE)
      else {
        console.warn(`[Collab] Dropped an update from peer ${peerId} past ${maxMessageBytes} bytes`)
      }
      return update !== null
    } catch {
      return false
    }
  }

  const sendUpdate = room.channel('yjs-update', (data, from) => {
    receive(from, () => (data.length > maxMessageBytes ? null : data))
  })
  const sendMissing = room.channel('sync-reply', (data, from) => {
    receive(from, () => inflateWithin(data, maxMessageBytes))
  })
  const sendStateVector = room.channel('sync-step1', (stateVector, from) =>
    sendMissing(deflateSync(Y.encodeStateAsUpdateV2(ydoc, stateVector)), from)
  )
  const sendAwareness = room.channel('awareness', (data, from) => {
    clientsOf.set(from, readAwarenessClients(data))
    applyAwarenessUpdate(awareness, data, REMOTE)
  })

  ydoc.on('updateV2', (update: Uint8Array, origin: unknown) => {
    if (origin !== REMOTE) sendUpdate(update)
  })
  awareness.on(
    'update',
    (clients: Record<'added' | 'updated' | 'removed', number[]>, origin: unknown) => {
      if (origin === REMOTE || origin === PEER_LEFT) return
      const changed = [clients.added, clients.updated, clients.removed].flat()
      sendAwareness(encodeAwarenessUpdate(awareness, changed))
    }
  )

  room.onPeerJoin((peerId) => {
    sendStateVector(Y.encodeStateVector(ydoc), peerId)
    sendAwareness(encodeAwarenessUpdate(awareness, [awareness.clientID]), peerId)
  })
  room.onPeerLeave((peerId) => {
    removeAwarenessStates(awareness, clientsOf.get(peerId) ?? [], PEER_LEFT)
    clientsOf.delete(peerId)
    updatePeersList()
    for (const handler of leaveHandlers) handler(peerId)
  })

  return {
    room,
    sendYjsUpdate: (update) => sendUpdate(update),
    onPeerLeave(gone) {
      leaveHandlers.add(gone)
      return () => leaveHandlers.delete(gone)
    }
  }
}

/**
 * How much deflated data is taken at a time. Deflate expands up to about 1,032 times, so a
 * hostile message goes at most some 16 MB over the limit before it is dropped.
 */
const INFLATE_STEP = 16 * 1024

/** The inflated data, or null once it is larger than `limit`. */
function inflateWithin(data: Uint8Array, limit: number): Uint8Array | null {
  const chunks: Uint8Array[] = []
  let size = 0
  const inflate = new Inflate((chunk) => {
    size += chunk.length
    if (size <= limit) chunks.push(chunk)
  })
  for (let from = 0; from < data.length; from += INFLATE_STEP) {
    const to = from + INFLATE_STEP
    inflate.push(data.subarray(from, to), to >= data.length)
    if (size > limit) return null
  }
  return concatBytes(chunks)
}

/** The clients an awareness update is about: a count, then each one's id, clock and state. */
function readAwarenessClients(update: Uint8Array): number[] {
  try {
    const decoder = createDecoder(update)
    return Array.from({ length: readVarUint(decoder) }, () => {
      const client = readVarUint(decoder)
      readVarUint(decoder)
      readVarString(decoder)
      return client
    })
  } catch {
    return []
  }
}

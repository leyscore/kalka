/** The states a room tab shows its own screen for, until the room's file arrives. */
export type PendingRoomStatus =
  /** The saved copy is loading, or the service that introduces peers has not answered yet. */
  | 'connecting'
  /** The service answered; people already in the room may not have met this peer yet. */
  | 'looking'
  /** Someone here has the file, and it is on its way. */
  | 'receiving'
  /** Nobody online has the file. */
  | 'waiting'
  /** The service that introduces peers does not answer. */
  | 'unreachable'
  /** The server does not have this document, or no longer. */
  | 'missing'
  /** The server's document has nothing in it, and a viewer cannot start it. */
  | 'empty'
  /** The server needs this person to sign in. */
  | 'signed-out'

/** The states a room tab shows the file in: with other people, or from this device's copy. */
type OpenRoomStatus = 'live' | 'alone'

/** Where a room tab stands, from what this device can observe by itself. */
export type RoomStatus = PendingRoomStatus | OpenRoomStatus

/** What a Kalka server said of a room's document. */
export interface ServerRoomState {
  /** It sent everything it keeps of the document. */
  loaded: boolean
  /** A version uploaded elsewhere is being applied, or an empty document is being started. */
  settling: boolean
  /** It does not have the document. */
  gone: boolean
  /** It wants this person to sign in first. */
  signInNeeded: boolean
}

export interface RoomStatusInput {
  /** Whether the tab shows the room's document. */
  hasDocument: boolean
  /** Whether this device's copy of the room was read, whatever it held. */
  savedCopyLoaded: boolean
  /** How long the tab has been in the room, in milliseconds. */
  openFor: number
  /** How long the service that introduces peers has been heard; null while it is not. */
  connectedFor: number | null
  /** How long that service takes to introduce everyone already in the room. */
  discoveryMs: number
  /** How long it may stay silent before the tab says so. */
  unreachableMs: number
  peerCount: number
  peersWithFile: number
  /** For a document a server keeps; absent in a live room. */
  server?: ServerRoomState | null
}

export function deriveRoomStatus(room: RoomStatusInput): RoomStatus {
  const { server } = room
  if (server?.gone) return 'missing'
  if (room.hasDocument) return room.peerCount > 0 ? 'live' : 'alone'
  if (server?.signInNeeded) return 'signed-out'
  if (!room.savedCopyLoaded) return 'connecting'
  // A server that has nothing more to send leaves a document only someone here could still have.
  if (server?.loaded && !server.settling) return room.peersWithFile > 0 ? 'receiving' : 'empty'
  if (!server && room.peersWithFile > 0) return 'receiving'
  if (room.connectedFor === null) {
    return room.openFor < room.unreachableMs ? 'connecting' : 'unreachable'
  }
  // A server is always there to answer, so there is nobody to look or wait for.
  if (server) return 'connecting'
  return room.connectedFor < room.discoveryMs ? 'looking' : 'waiting'
}

/** Whether the tab shows the room's file, rather than the screen that waits for it. */
export function showsRoomDocument(status: RoomStatus): status is OpenRoomStatus {
  return status === 'live' || status === 'alone'
}

/** Whether the file may still come by itself in a moment, so the tab shows progress. */
export function isFetchingRoom(status: RoomStatus): boolean {
  return ['connecting', 'looking', 'receiving'].includes(status)
}

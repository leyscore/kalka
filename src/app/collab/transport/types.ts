export type CollabActionReceiver = (data: Uint8Array, peerId: string) => void

/** One kind of message: how to send it, to one peer or to everyone, and how to receive it. */
export type CollabAction = [
  send: (data: Uint8Array, peerId?: string) => void,
  receive: (handler: CollabActionReceiver) => void
]

/** What carries a room's messages between the peers in it. */
export interface CollabRoomTransport {
  /** Opens a kind of message, under a name of at most `MAX_ACTION_NAME_BYTES` bytes. */
  makeAction(namespace: string): CollabAction
  onPeerJoin(handler: (peerId: string) => void): void
  onPeerLeave(handler: (peerId: string) => void): void
  /**
   * Whether the service that introduces peers can be heard. While it cannot, an empty room may
   * only mean that nobody could answer.
   */
  signalingConnected(): boolean
  /** How long that service takes to introduce everyone who was already in the room. */
  readonly discoveryMs: number
  leave(): Promise<void>
}

export type JoinCollabRoom = (roomId: string) => CollabRoomTransport

/** Trystero's limit, in UTF-8. */
export const MAX_ACTION_NAME_BYTES = 12

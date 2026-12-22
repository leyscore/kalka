/** Sends a message to everyone in the room, or to one peer. */
export type SendMessage = (data: Uint8Array, onlyTo?: string) => void
export type ReceiveMessage = (data: Uint8Array, from: string) => void

type PeerHandler = (peerId: string) => void

/** Carries a room's messages between the peers in it. */
export interface CollabRoomTransport {
  /**
   * Opens a kind of message, once for each name, of at most `MAX_CHANNEL_NAME_BYTES`. Without
   * `receive`, what others send there is ignored.
   */
  channel(name: string, receive?: ReceiveMessage): SendMessage
  onPeerJoin(met: PeerHandler): void
  onPeerLeave(gone: PeerHandler): void
  /** How long meeting everyone already in the room takes, once connected. */
  readonly discoveryMs: number
  /**
   * Whether the service that introduces peers can be heard. While it cannot, an empty room may
   * only mean that nobody could answer.
   */
  signalingConnected(): boolean
  leave(): Promise<void>
}

export type JoinCollabRoom = (roomId: string) => CollabRoomTransport

/** Trystero's limit, in UTF-8. */
export const MAX_CHANNEL_NAME_BYTES = 12

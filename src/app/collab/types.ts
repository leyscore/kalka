import type { InferOutput } from 'valibot'

import type { Color } from '@kalka/scene-graph/primitives'

import type { RoomSession } from '@/app/collab/session'
import type { peerSchema } from '@/app/presence/schema'

/** Someone else in the room: what their device publishes, with their introduction read. */
export interface RemotePeer extends Omit<InferOutput<typeof peerSchema>, 'user'> {
  clientId: number
  color: Color
  name: string
  /** What their pixel creature is drawn from; builds before avatars do not send it. */
  avatarSeed?: string
}

/** What the interface reads of the tab's room. Everything is null or empty outside one. */
export interface RoomView {
  peers: readonly RemotePeer[]
  roomId: string | null
  status: RoomSession['status']['value'] | null
  /** What a Kalka server lets this person do; null in a live room, where everyone may edit. */
  serverRole: RoomSession['serverRole']['value']
}

export function viewRoom(room: RoomSession | undefined): RoomView {
  if (!room) return { peers: [], roomId: null, status: null, serverRole: null }
  const { roomId, peers, status, serverRole } = room
  return { roomId, peers: peers.value, status: status.value, serverRole: serverRole.value }
}

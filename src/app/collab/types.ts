import type { Color } from '@kalka/scene-graph/primitives'

import type { RoomStatus } from '@/app/collab/room/status'
import type { ServerRole } from '@/app/collab/transport/server'
import type { AgentPresence, PersonPoint } from '@/app/presence/types'

/** Someone else in the room, as their device describes them. */
export interface RemotePeer {
  clientId: number
  name: string
  color: Color
  /** What their pixel creature is drawn from; builds before avatars do not send it. */
  avatarSeed?: string
  /** Where their pointer is. */
  cursor?: PersonPoint
  selection?: string[]
  /** The agents they run. */
  agents: AgentPresence[]
  /** The version of the shared layer tree their build writes. */
  treeFormat?: number
  /** Whether they have the room's document, for someone still waiting for it. */
  hasFile?: boolean
}

/** The room of the tab on screen, and who this person is in it. */
export interface CollabState {
  inRoom: boolean
  roomId: string | null
  status: RoomStatus | null
  peers: RemotePeer[]
  /** What a Kalka server lets this person do; null in a live room, where everyone may edit. */
  serverRole: ServerRole | null
  localName: string
  localColor: Color
  /** False while they still go by a generated name. */
  hasChosenName: boolean
}

/** What shows before a workspace provides collaboration: no room, and nobody in it. */
export const DEFAULT_COLLAB_STATE: CollabState = {
  inRoom: false,
  roomId: null,
  status: null,
  peers: [],
  serverRole: null,
  localName: '',
  localColor: { r: 0.5, g: 0.5, b: 0.5, a: 1 },
  hasChosenName: false
}

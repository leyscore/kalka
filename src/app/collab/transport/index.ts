import { appRuntimeConfig } from '@/app/runtime/config'

import { joinTestCollabRoom } from './test'
import { joinTrysteroCollabRoom } from './trystero'
import type { JoinCollabRoom } from './types'

/** Joins a live room: peer to peer, or through the tests' relay in a development build. */
export const joinCollabRoom: JoinCollabRoom = (roomId) => {
  const inTest = import.meta.env.DEV && appRuntimeConfig.collaborationTransport === 'test'
  return inTest ? joinTestCollabRoom(roomId) : joinTrysteroCollabRoom(roomId)
}

export type { CollabRoomTransport, JoinCollabRoom } from './types'

import { randomIndex } from '@kalka/scene-graph/random'

import { parsePeer } from '@/app/presence/schema'
import { ROOM_ID_CHARS, ROOM_ID_LENGTH } from '@/constants'

import type { RemotePeer } from './types'

/** Everyone else in the room. Their state comes from other devices, so it is checked first. */
export function buildRemotePeers(
  states: ReadonlyMap<number, Record<string, unknown>>,
  ownClientId: number
): RemotePeer[] {
  const others = [...states].filter(([clientId]) => clientId !== ownClientId)
  return others.flatMap(([clientId, state]) => parsePeer(clientId, state) ?? [])
}

/** A room's id is all it takes to enter, so it comes from the system's secure randomness. */
export function generateRoomId(): string {
  const pick = () => ROOM_ID_CHARS.charAt(randomIndex(ROOM_ID_CHARS.length))
  return Array.from({ length: ROOM_ID_LENGTH }, pick).join('')
}

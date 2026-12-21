import { getRelaySockets, joinRoom, type BaseRoomConfig } from 'trystero/mqtt'

import { COLLAB_APP_ID } from '@/constants'

import type { JoinCollabRoom } from './types'

/**
 * A peer announces itself to the brokers about every 5.3 seconds. Two rounds and a WebRTC
 * handshake later, whoever was in the room has met it.
 */
const DISCOVERY_MS = 12_000

/** Public servers that find a direct path between peers, or relay when there is none. */
const STUN_URLS = ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478']
const TURN_URLS = ['turn:openrelay.metered.ca:443', 'turn:openrelay.metered.ca:443?transport=tcp']
/** The relay is open to anyone: its published login is not a secret. */
const OPEN_RELAY = 'openrelayproject'

const config: BaseRoomConfig = {
  appId: COLLAB_APP_ID,
  rtcConfig: {
    iceServers: [
      { urls: STUN_URLS },
      { urls: TURN_URLS, username: OPEN_RELAY, credential: OPEN_RELAY }
    ]
  }
}

/** Joins a room from peer to peer, over WebRTC, with public MQTT brokers to introduce peers. */
export const joinTrysteroCollabRoom: JoinCollabRoom = (roomId) => {
  const room = joinRoom(config, roomId)
  return {
    makeAction(namespace) {
      const [send, receive] = room.makeAction<Uint8Array>(namespace)
      return [
        (data, peerId) => void send(data, peerId),
        (handler) => receive((data, peerId) => handler(new Uint8Array(data), peerId))
      ]
    },
    onPeerJoin: room.onPeerJoin,
    onPeerLeave: room.onPeerLeave,
    // All the rooms of a window share the brokers, and one that answers is enough.
    signalingConnected: () =>
      Object.values(getRelaySockets()).some(({ readyState }) => readyState === WebSocket.OPEN),
    discoveryMs: DISCOVERY_MS,
    leave: () => room.leave()
  }
}

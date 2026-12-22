import type { JoinCollabRoom } from '@/app/collab/transport'
import type { CollabActionReceiver } from '@/app/collab/transport/types'

/** Someone in a room: what they do with messages, by kind, and when others come and go. */
class Member {
  readonly receivers = new Map<string, CollabActionReceiver>()
  readonly greet: ((peerId: string) => void)[] = []
  readonly farewell: ((peerId: string) => void)[] = []

  constructor(readonly id: string) {}
}

/**
 * Rooms that need no network. Whoever joins an id meets the others there, and like over a
 * network, nothing arrives before the code that sent it is done.
 */
export function createMemoryRooms(): { join: JoinCollabRoom; settle: () => Promise<void> } {
  const rooms = new Map<string, Set<Member>>()
  let joined = 0

  const join: JoinCollabRoom = (roomId) => {
    const room = rooms.get(roomId) ?? new Set()
    rooms.set(roomId, room)
    joined += 1
    const me = new Member(`peer-${joined}`)
    const others = () => [...room].filter((member) => member !== me)

    // Later, because both sides first have to say what they do when they meet.
    queueMicrotask(() => {
      room.add(me)
      for (const other of others()) {
        other.greet.forEach((meet) => meet(me.id))
        me.greet.forEach((meet) => meet(other.id))
      }
    })

    return {
      discoveryMs: 0,
      signalingConnected: () => true,
      onPeerJoin: (meet) => void me.greet.push(meet),
      onPeerLeave: (part) => void me.farewell.push(part),
      makeAction: (kind) => [
        (data, onlyTo) => {
          const recipients = others().filter(({ id }) => !onlyTo || id === onlyTo)
          for (const { receivers } of recipients) {
            const message = data.slice()
            queueMicrotask(() => receivers.get(kind)?.(message, me.id))
          }
        },
        (receive) => void me.receivers.set(kind, receive)
      ],
      leave: async () => {
        room.delete(me)
        for (const { farewell } of room) farewell.forEach((part) => part(me.id))
      }
    }
  }

  /** Waits until messages, the answers to them, and the answers to those have arrived. */
  const settle = async () => {
    for (let turns = 20; turns > 0; turns -= 1) await Bun.sleep(0)
  }

  return { join, settle }
}

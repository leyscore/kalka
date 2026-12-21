import { useCollaborationMessages } from '@kalka/vue'

import { parseRoomInput } from '@/app/collab/room/id'
import { joinRoom } from '@/app/collab/rooms'

/**
 * Opens the room of a pasted link or id in its own tab. False when the text names no room, for
 * the field it was pasted in to say so.
 */
export function useJoinRoom(): (input: string) => boolean {
  const messages = useCollaborationMessages()
  return (input) => {
    const roomId = parseRoomInput(input)
    return roomId !== null && joinRoom(roomId, { tabName: messages.value.sharedFile }) !== null
  }
}

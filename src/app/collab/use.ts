import { computed } from 'vue'

import {
  activeRoom,
  activeTabLeftRoom,
  dismissLeftRoomNote,
  joinRoom,
  leaveRoom,
  shareDocument,
  type JoinRoomOptions
} from '@/app/collab/rooms'
import { viewRoom } from '@/app/collab/types'
import { follow, presenceOf } from '@/app/presence/registry'
import type { FollowTarget } from '@/app/presence/types'
import { activeTab } from '@/app/tabs'

/**
 * The room of the tab on screen, whichever it is, and what the interface does with it. Rooms
 * themselves live in `src/app/collab/rooms.ts`, and who this person is in `./identity.ts`.
 */
export function useCollab() {
  const tabStore = () => activeTab.value?.store

  return {
    room: computed(() => viewRoom(activeRoom.value)),
    leftRoom: activeTabLeftRoom,
    following: computed(() => {
      const store = tabStore()
      return store ? presenceOf(store).following.value : null
    }),
    /** Opens a room in its own tab; false when the id is not one of a room. */
    join: (roomId: string, options: JoinRoomOptions) => joinRoom(roomId, options) !== null,
    /** Puts the document on screen into a room, and returns the room's id; null on Home. */
    shareCurrentDoc(roomId?: string): string | null {
      const store = activeTab.value?.kind === 'home' ? undefined : tabStore()
      return store ? shareDocument(store, roomId).roomId : null
    },
    disconnect: () => {
      if (activeRoom.value) leaveRoom(activeRoom.value)
    },
    updateCursor: (x: number, y: number, pageId: string) =>
      activeRoom.value?.updateCursor(x, y, pageId),
    updateSelection: (ids: string[]) => activeRoom.value?.updateSelection(ids),
    dismissLeftRoomNote() {
      const store = tabStore()
      if (store) dismissLeftRoomNote(store)
    },
    follow(target: FollowTarget | null) {
      const store = tabStore()
      if (store) follow(store, target)
    }
  }
}

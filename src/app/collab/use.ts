import { computed } from 'vue'

import { useCollabIdentity } from '@/app/collab/identity'
import {
  activeRoom,
  activeTabLeftRoom,
  dismissLeftRoomNote,
  joinRoom,
  leaveRoom,
  shareDocument,
  type JoinRoomOptions
} from '@/app/collab/rooms'
import { DEFAULT_COLLAB_STATE, type CollabState } from '@/app/collab/types'
import { follow, presenceOf } from '@/app/presence/registry'
import type { FollowTarget } from '@/app/presence/types'
import { activeTab } from '@/app/tabs'

export { COLLAB_KEY, useCollabInjected } from '@/app/collab/context'
export { DEFAULT_COLLAB_STATE }

/**
 * Collaboration as the interface sees it: the room of the tab on screen, whichever it is, and who
 * this person is in every room. Rooms themselves live in `src/app/collab/rooms.ts`.
 */
export function useCollab() {
  const identity = useCollabIdentity()
  const tabStore = () => activeTab.value?.store

  const state = computed((): CollabState => {
    const room = activeRoom.value
    return {
      inRoom: room !== undefined,
      roomId: room?.roomId ?? null,
      status: room?.status.value ?? null,
      peers: room?.peers.value ?? [],
      serverRole: room?.serverRole.value ?? null,
      localName: identity.name.value,
      localColor: identity.color,
      hasChosenName: identity.hasChosenName.value
    }
  })

  return {
    state,
    remotePeers: computed(() => state.value.peers),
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
    setLocalName: (name: string) => identity.setName(name),
    follow(target: FollowTarget | null) {
      const store = tabStore()
      if (store) follow(store, target)
    }
  }
}

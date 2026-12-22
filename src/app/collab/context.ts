import { computed, inject, type ComputedRef, type InjectionKey } from 'vue'

import { viewRoom, type RoomView } from '@/app/collab/types'
import type { useCollab } from '@/app/collab/use'

export type CollabReturn = ReturnType<typeof useCollab>

/** The workspace provides `useCollab()` once; a component shown without it has no room. */
export const COLLAB_KEY: InjectionKey<CollabReturn> = Symbol('collab')

export const useCollabInjected = () => inject(COLLAB_KEY, undefined)

/** The room of the tab on screen, for what only shows it. */
export function useRoomView(): ComputedRef<RoomView> {
  return useCollabInjected()?.room ?? computed(() => viewRoom(undefined))
}

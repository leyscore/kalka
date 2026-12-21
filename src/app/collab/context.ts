import { computed, inject, type ComputedRef, type InjectionKey } from 'vue'

import { DEFAULT_COLLAB_STATE, type CollabState } from '@/app/collab/types'
import type { useCollab } from '@/app/collab/use'

export type CollabReturn = ReturnType<typeof useCollab>

/** The workspace provides `useCollab()` once; a component shown without it has no room. */
export const COLLAB_KEY: InjectionKey<CollabReturn> = Symbol('collab')

export const useCollabInjected = () => inject(COLLAB_KEY, undefined)

/** The room of the tab on screen, for what only shows it. */
export function useCollabState(): ComputedRef<CollabState> {
  const collab = useCollabInjected()
  return computed(() => collab?.state.value ?? DEFAULT_COLLAB_STATE)
}

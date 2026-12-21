import { watch } from 'vue'
import type { Awareness } from 'y-protocols/awareness'

import type { Color } from '@kalka/scene-graph/primitives'

import type { EditorStore } from '@/app/editor/active-store'
import { presenceOf, setOwnerColor } from '@/app/presence/registry'

/** Shows our agents to the room, in our color there, until the returned stop runs. */
export function publishLocalAgents(
  store: EditorStore,
  awareness: Awareness,
  color: Color
): () => void {
  setOwnerColor(store, color)
  const { agents } = presenceOf(store)
  const stopAgents = watch(
    agents,
    () => awareness.setLocalStateField('agents', agents.value),
    { immediate: true }
  )
  return () => {
    stopAgents()
    setOwnerColor(store, null)
  }
}

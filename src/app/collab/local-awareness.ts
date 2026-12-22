import { watch } from 'vue'
import type { Awareness } from 'y-protocols/awareness'

import type { Color } from '@kalka/scene-graph/primitives'

import type { EditorStore } from '@/app/editor/active-store'
import { presenceOf, setOwnerColor } from '@/app/presence/registry'

/** Shows our agents to the room, in our color there, until the returned stop runs. */
export function publishLocalAgents(store: EditorStore, awareness: Awareness, color: Color) {
  setOwnerColor(store, color)
  const publish = (agents: unknown) => awareness.setLocalStateField('agents', agents)
  const stopWatching = watch(presenceOf(store).agents, publish, { immediate: true })
  return (): void => {
    stopWatching()
    setOwnerColor(store, null)
  }
}

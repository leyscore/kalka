import { shallowRef, type ShallowRef } from 'vue'

import { mayShowAtRest, type StateCase, type WrittenHTML } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'

/** The state open in the panel, which the canvas shows its page in. */
export interface OpenState {
  artboardId: string
  when: StateCase
  label: string
  /** The page's code with a value still being picked. */
  draft: WrittenHTML | null
}

const openStates = new WeakMap<EditorStore, ShallowRef<OpenState | null>>()

export function openPageState(store: EditorStore): ShallowRef<OpenState | null> {
  let open = openStates.get(store)
  if (!open) openStates.set(store, (open = shallowRef<OpenState | null>(null)))
  return open
}

/** Whether the canvas shows a page in a window of another width, its layers in other places. */
export function showsOtherScreen(store: EditorStore): boolean {
  const open = openPageState(store).value
  if (!open || open.when.media.length === 0) return false
  const artboard = store.graph.getNode(open.artboardId)
  return artboard !== undefined && !mayShowAtRest({ ...open.when, states: [] }, artboard.width)
}

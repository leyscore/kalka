import { computed, effectScope, nextTick, shallowRef, watch, type ShallowRef } from 'vue'

import {
  keepsWrittenHTML,
  mayShowAtRest,
  pageMoves,
  writtenArtboard,
  type StateCase,
  type WrittenHTML
} from '@kalka/scene-graph'
import { useSceneComputed } from '@kalka/vue'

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

const playing = new WeakMap<EditorStore, ShallowRef<string | null>>()

/**
 * The artboard whose page the canvas plays, animations and all. It rests again as soon as another
 * layer is selected or a state is opened, so what moves is never in the way of an edit.
 */
export function playingPage(store: EditorStore): ShallowRef<string | null> {
  const known = playing.get(store)
  if (known) return known
  const id = shallowRef<string | null>(null)
  playing.set(store, id)
  effectScope(true).run(() => {
    watch(
      [() => [...store.state.selectedIds].join(' '), openPageState(store)],
      () => (id.value = null)
    )
  })
  return id
}

/** Plays the page the selected layer is in, when something in it moves. */
export function usePagePlay(store: EditorStore) {
  const playingId = playingPage(store)
  const moving = useSceneComputed(() => {
    const [id, ...others] = store.state.selectedIds
    const layer = id && others.length === 0 ? store.graph.getNode(id) : undefined
    const artboard = layer && keepsWrittenHTML() ? writtenArtboard(store.graph, layer) : null
    return artboard?.written && pageMoves(artboard.written) ? artboard.id : null
  })
  return {
    canPlay: computed(() => moving.value !== null),
    isPlaying: computed(() => playingId.value !== null),
    toggle: () => {
      if (playingId.value) playingId.value = null
      else {
        // The state open in the panel closes: it holds the page still.
        openPageState(store).value = null
        void nextTick(() => (playingId.value = moving.value))
      }
    }
  }
}

import { isEqual } from 'es-toolkit'
import { computed, type ComputedRef } from 'vue'

import { useEditor } from '#vue/editor/context'

/** Reads the scene again after an edit, or once the selection or the page is another. */
function sceneReader<T>(read: () => T): () => T {
  const { state } = useEditor()
  return () => {
    void [state.sceneVersion, state.selectedIds, state.currentPageId]
    return read()
  }
}

/** A value read from the scene, which is not reactive itself, kept up to date with it. */
export function useSceneComputed<T>(read: () => T): ComputedRef<T> {
  return computed(sceneReader(read))
}

/**
 * Scene-derived state that keeps its previous value while it reads the same, so an edit
 * elsewhere in the scene, such as a keystroke, does not re-render what shows it. The value must
 * be a plain snapshot, never the graph's own objects, which change in place.
 */
export function useStableSceneComputed<T>(read: () => T): ComputedRef<T> {
  const readNow = sceneReader(read)
  return computed<T>((shown) => {
    const next = readNow()
    return shown !== undefined && isEqual(shown, next) ? shown : next
  })
}

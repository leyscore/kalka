import { watchDebounced } from '@vueuse/core'

import { createGestureRest } from '@/app/runtime/gesture-rest'
import { createLatestRunner } from '@/app/runtime/latest'

/** A document saves itself this long after its last edit. */
const QUIET_MS = 3000
/** A save that comes due during a gesture waits for its end, this long at most. */
const GESTURE_WAIT_MS = 5000

export interface AutosaveOptions {
  /** A counter that grows with each edit, but not when layout or fonts move things. */
  revision: () => number
  /** Whether autosave is on and the document has edits its own place lacks. */
  isDue: () => boolean
  save: () => Promise<void>
  /** Told when autosave starts failing, once until a save works again. */
  onFailure?: (error: unknown) => void
}

/** Saves the document after each pause in the editing, one save at a time. */
export function createAutosave({ revision, isDue, save, onFailure }: AutosaveOptions) {
  let failing = false
  const warn = (error: unknown) => console.warn('Autosave failed:', error)

  const saves = createLatestRunner(async () => {
    if (!isDue()) return
    try {
      await save()
      failing = false
    } catch (error) {
      if (!failing) {
        failing = true
        onFailure?.(error)
      }
      throw error
    }
  }, warn)

  const atRest = createGestureRest(() => void saves.run().catch(warn), GESTURE_WAIT_MS)
  const stopWatching = watchDebounced(revision, () => atRest.run(), { debounce: QUIET_MS })

  return {
    /** Saves now if there is something to save. */
    saveNow: saves.run,
    /** Whether the last save failed, so the file no longer holds the latest changes. */
    isFailing: () => failing,
    dispose(): void {
      stopWatching()
      atRest.cancel()
      saves.stop()
    }
  }
}

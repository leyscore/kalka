import { watchDebounced } from '@vueuse/core'

import { createLatestRunner } from '@/app/runtime/latest'

/** A document saves itself this long after its last edit. */
const QUIET_MS = 3000

export interface AutosaveOptions {
  /** The document's content revision; rendering and layout do not advance it. */
  revision: () => number
  /** Whether autosave is on and the document has edits its own place lacks. */
  isDue: () => boolean
  /** Saves the document as it is now. */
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

  const stopWatching = watchDebounced(revision, () => void saves.run().catch(warn), {
    debounce: QUIET_MS
  })

  return {
    /** Saves now if there is something to save. */
    saveNow: saves.run,
    /** Whether the last save failed, so the file no longer holds the latest changes. */
    isFailing: () => failing,
    dispose(): void {
      stopWatching()
      saves.stop()
    }
  }
}

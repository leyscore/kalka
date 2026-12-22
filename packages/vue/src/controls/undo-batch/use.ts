import { tryOnScopeDispose, useTimeoutFn } from '@vueuse/core'
import { getCurrentInstance, onDeactivated } from 'vue'

import type { UndoManager } from '@kalka/scene-graph'

/** How long a pause ends a run of changes. */
const PAUSE_MS = 300

/**
 * Makes one undo step of changes that come in quick succession, such as typing or a drag in a
 * color picker. `beginInteractiveEdit` tells the editor that a run started and returns how to
 * tell it that the run ended.
 */
export function useUndoBatch(undo: UndoManager, beginInteractiveEdit?: () => () => void) {
  let run: { key: string; end?: () => void } | undefined

  function close(): void {
    if (!run) return
    const { end } = run
    try {
      undo.commitBatch()
    } finally {
      run = undefined
      end?.()
    }
  }

  const pause = useTimeoutFn(close, PAUSE_MS, { immediate: false })

  /** Ends the run now, so the next change is a step of its own. */
  function flush(): void {
    pause.stop()
    close()
  }

  /** Call before each change: changes with the same key join the run under way. */
  function ensure(key: string, label: string): void {
    // Someone else's step is open, and what changes meanwhile belongs to it.
    if (!run && undo.isBatching) return
    if (run?.key !== key) {
      flush()
      undo.beginBatch(label)
      run = { key, end: beginInteractiveEdit?.() }
    }
    pause.start()
  }

  // The changes are made already, so leaving keeps them as a step instead of taking them back.
  tryOnScopeDispose(flush)
  if (getCurrentInstance()) onDeactivated(flush)

  return { ensure, flush }
}

import { computed, shallowRef, watch } from 'vue'

import type { Editor } from '@kalka/core/editor'

import type { Gesture, Gestures } from '#vue/canvas/gestures/table'
import type { CanvasPress } from '#vue/shared/input/select'
import type { DragState } from '#vue/shared/input/types'

/**
 * The drag going on over the canvas, one at a time from its press to its release or cancel. It is
 * let go before what it did is kept or put back, so nothing that follows from that ends it twice.
 */
export function createGestureSession(editor: Editor, gestures: () => Gestures) {
  const drag = shallowRef<DragState | null>(null)
  const type = computed(() => drag.value?.type ?? null)

  // The editor hides its layout hints while a layer's geometry is being dragged.
  watch(type, (now) =>
    editor.setTransforming(now === 'move' || now === 'resize' || now === 'rotate')
  )

  function gestureOf(d: DragState): Gesture {
    // Each kind is stored with the gesture for its own drags.
    return gestures()[d.type] as Gesture
  }

  function letGo(): DragState | null {
    const current = drag.value
    drag.value = null
    // Another canvas of a split view may have a drag of its own in the same state.
    if (current) editor.state.exclusiveDrag = false
    return current
  }

  /** Puts back what the drag changed, when its kind can be. */
  function cancel() {
    const cancelled = letGo()
    if (cancelled) gestureOf(cancelled).cancel?.(cancelled)
  }

  function start(next: DragState) {
    // Another button can go down during the drag, and what an exclusive one draws would stay.
    if (drag.value && gestureOf(drag.value).exclusive) cancel()
    editor.setMeasurementMode('off')
    drag.value = next
    editor.state.exclusiveDrag = gestureOf(next).exclusive === true
  }

  return {
    drag,
    type,
    start,
    move(at: CanvasPress) {
      if (drag.value) gestureOf(drag.value).move(drag.value, at)
    },
    /** Keeps what the drag did; returns whether the canvas is back to hovering. */
    release(): boolean {
      const released = letGo()
      if (!released) return false
      const { release, staysOnTool } = gestureOf(released)
      release?.(released)
      return !staysOnTool
    },
    cancel,
    /** Whether Escape cancels the drag. */
    escapes: () => drag.value !== null && gestureOf(drag.value).escapes === true
  }
}

export type GestureSession = ReturnType<typeof createGestureSession>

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

  // Canvas chrome that explains layout, such as auto layout child outlines, steps aside while
  // layers move, resize, or rotate.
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
    return current
  }

  function start(next: DragState) {
    editor.setMeasurementMode('off')
    drag.value = next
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
    /** Puts back what the drag changed, when its kind can be. */
    cancel() {
      const cancelled = letGo()
      if (cancelled) gestureOf(cancelled).cancel?.(cancelled)
    },
    /** Whether Escape cancels the drag. */
    escapes: () => drag.value !== null && gestureOf(drag.value).escapes === true
  }
}

export type GestureSession = ReturnType<typeof createGestureSession>

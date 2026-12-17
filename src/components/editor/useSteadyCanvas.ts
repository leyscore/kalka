import { nextTick, watch, type WatchSource } from 'vue'

import type { EditorStore } from '@/app/editor/active-store'

const CANVAS_SELECTOR = '[data-test-id="canvas-element"]'

function canvasOrigin(): { left: number; top: number } | null {
  const canvas = document.querySelector(CANVAS_SELECTOR)
  if (!canvas) return null
  const { left, top } = canvas.getBoundingClientRect()
  return { left, top }
}

/**
 * Keeps the design where it was on screen when the layout around the canvas changes, such as
 * the panels hiding as preview starts: the canvas moves by their width, and the view pans back
 * by as much, so the frames do not jump to the left and back again.
 */
export function useSteadyCanvas(store: EditorStore, layout: WatchSource<unknown>): void {
  watch(
    layout,
    () => {
      const before = canvasOrigin()
      if (!before) return
      void nextTick(() => {
        const after = canvasOrigin()
        if (!after) return
        const dx = before.left - after.left
        const dy = before.top - after.top
        if (dx !== 0 || dy !== 0) store.pan(dx, dy)
      })
    },
    { flush: 'pre' }
  )
}

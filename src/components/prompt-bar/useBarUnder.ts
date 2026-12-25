import { refDebounced, useElementSize } from '@vueuse/core'
import { clamp, isEqual } from 'es-toolkit'
import { computed, type Ref } from 'vue'

import { framesBounds } from '@/app/ai/versions/frames'
import type { EditorStore } from '@/app/editor/active-store'
import { appRuntimeConfig } from '@/app/runtime/config'

export interface CanvasView {
  panX: number
  panY: number
  zoom: number
  currentPageId: string
}

/**
 * Clear of the size shown under the selection, and of the tools at the bottom. A layer fitted to
 * the canvas leaves less room than that: the bar then moves up, over the end of it at most.
 */
const ROOM = { gap: 36, bar: 78, foot: 76, side: 12, over: 64 }
const REST_MS = 180

interface Place {
  id: string
  left: number
  top: number
}

interface BarUnder {
  /** What the bar moves in, as large as the canvas. */
  layer: Readonly<Ref<HTMLElement | null>>
  bar: Readonly<Ref<HTMLElement | null>>
  view: () => CanvasView
  /** The layer the bar is about; null when there is none. */
  target: () => string | null
}

/**
 * Places a bar under a layer of the canvas. It comes once the layer rests, so it never trails a
 * drag, and leaves when there is nothing to hold on to.
 */
export function useBarUnder(store: EditorStore, { layer, bar, view, target }: BarUnder) {
  const { width, height } = useElementSize(layer)
  const { width: barWidth, height: barHeight } = useElementSize(bar, undefined, {
    box: 'border-box'
  })

  const place = computed<Place | null>((previous) => {
    void store.state.sceneVersion
    const id = target()
    if (!appRuntimeConfig.showChrome || store.state.viewOnly || !id) return null
    const box = framesBounds(store.graph, [id])
    if (!box) return null
    const { panX, panY, zoom } = view()
    const bottom = box.bottom * zoom + panY
    const lowest = height.value - ROOM.foot - ROOM.bar
    // Nothing to hold on to once the bottom of the layer is out of view.
    if (bottom < 0 || bottom > lowest + ROOM.over) return null
    const next = {
      id,
      left: ((box.x + box.right) / 2) * zoom + panX,
      top: Math.min(bottom + ROOM.gap, lowest)
    }
    return isEqual(previous, next) ? (previous ?? next) : next
  })
  const rested = refDebounced(place, REST_MS)
  const shown = computed(() => (isEqual(rested.value, place.value) ? place.value : null))
  /** The middle of the bar, moved so that no end of it leaves the canvas. */
  const middle = computed(() => {
    const half = barWidth.value / 2 + ROOM.side
    return clamp(shown.value?.left ?? 0, half, Math.max(half, width.value - half))
  })
  /** On a narrow canvas the bar takes more rows, and moves up so they stay clear of the tools. */
  const topEdge = computed(() =>
    Math.min(shown.value?.top ?? 0, height.value - ROOM.foot - barHeight.value)
  )
  const position = computed(() => ({ left: `${middle.value}px`, top: `${topEdge.value}px` }))
  return { shown, position }
}

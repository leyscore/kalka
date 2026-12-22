import { useEventListener } from '@vueuse/core'
import { computed, onScopeDispose, type Ref } from 'vue'

import type { Editor } from '@kalka/core/editor'

import { createFrameRequest } from '#vue/canvas/frame-request'
import { PINCH_SCALE_EXPONENT } from '#vue/shared/input/wheel'

/** What WebKit says of a pinch: how far the fingers spread since it began, and around where. */
type Pinch = Pick<Touch, 'clientX' | 'clientY'> & { scale: number }

/**
 * Zooms on WebKit pinch gestures, which WebKit reports as gesture events instead of Ctrl+wheel.
 * It listens on the canvas's container, so pinches over layers laid on the canvas, such as
 * Preview's live controls and comment pins, zoom it too; they can forward wheel events, but not
 * gestures.
 */
export function useWebKitPinch(canvas: Ref<HTMLCanvasElement | null>, editor: Editor) {
  const container = computed(() => canvas.value?.parentElement)
  let startZoom = 1
  let latest: Pinch | null = null

  const frames = createFrameRequest(() => {
    const box = latest && canvas.value?.getBoundingClientRect()
    if (latest && box) {
      const zoom = startZoom * latest.scale ** PINCH_SCALE_EXPONENT
      editor.setHoveredNode(null)
      editor.setZoomAroundPoint(zoom, latest.clientX - box.left, latest.clientY - box.top)
    }
    latest = null
    return false
  })
  onScopeDispose(frames.cancel)

  function listen(name: string, handle?: (gesture: Pinch) => void) {
    // The DOM library types neither these events nor their names on elements.
    useEventListener(
      container,
      name as 'pointermove',
      (event: Event) => {
        event.preventDefault()
        handle?.(event as Event & Pinch)
      },
      { passive: false }
    )
  }
  listen('gesturestart', () => {
    startZoom = editor.state.zoom
  })
  listen('gesturechange', ({ scale, clientX, clientY }) => {
    latest = { scale, clientX, clientY }
    frames.request()
  })
  listen('gestureend')
}

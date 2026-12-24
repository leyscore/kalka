import { useEventListener } from '@vueuse/core'
import { onScopeDispose, type Ref } from 'vue'

import type { Editor } from '@kalka/core/editor'
import { emitNavigationTrace } from '@kalka/core/profiler'

import { createFrameRequest } from '#vue/canvas/frame-request'
import { createWheelSteps } from '#vue/shared/input/wheel'

/** How long (ms) after the last wheel event the canvas counts as still. */
const SETTLE_DELAY = 120

/** What the wheel asked for since the last frame; a zoom in it leaves the panning out. */
interface PendingNavigation {
  deltaX: number
  deltaY: number
  /** The factor to zoom by, about a point of the canvas element. */
  zoom: { scale: number; x: number; y: number } | null
}

/** Pans and zooms the canvas with the wheel or a trackpad, at most once per frame. */
export function useWheelNavigation(canvas: Ref<HTMLCanvasElement | null>, editor: Editor) {
  const wheelStep = createWheelSteps()
  let pending: PendingNavigation = { deltaX: 0, deltaY: 0, zoom: null }
  let settling: ReturnType<typeof setTimeout> | undefined

  function settle() {
    clearTimeout(settling)
    editor.setNavigationPhase('settling')
    settling = setTimeout(() => {
      editor.setNavigationPhase('idle')
      editor.requestRepaint()
    }, SETTLE_DELAY)
  }

  const frames = createFrameRequest(() => {
    const { deltaX, deltaY, zoom } = pending
    pending = { deltaX: 0, deltaY: 0, zoom: null }
    emitNavigationTrace('wheel:flush', {
      deltaX,
      deltaY,
      zoomScale: zoom?.scale ?? 1,
      zoom: zoom !== null
    })
    editor.setHoveredNode(null)
    if (zoom) editor.setZoomAroundPoint(editor.state.zoom * zoom.scale, zoom.x, zoom.y)
    else editor.pan(deltaX, deltaY)
    settle()
    return false
  })

  function onWheel(event: WheelEvent) {
    event.preventDefault()
    const { deltaX, deltaY, deltaMode, ctrlKey, metaKey, shiftKey, clientX, clientY } = event
    emitNavigationTrace('wheel:received', {
      deltaX,
      deltaY,
      deltaMode,
      ctrlKey,
      metaKey,
      shiftKey,
      clientX,
      clientY,
      trusted: event.isTrusted
    })

    const step = wheelStep(event)
    editor.setNavigationPhase(step.kind, performance.now())
    const box = step.kind === 'zoom' ? canvas.value?.getBoundingClientRect() : undefined
    if (step.kind === 'pan') {
      pending.deltaX -= step.dx
      pending.deltaY -= step.dy
    } else if (box) {
      const scale = (pending.zoom?.scale ?? 1) * step.scale
      pending.zoom = { scale, x: clientX - box.left, y: clientY - box.top }
    }
    frames.request()
  }

  useEventListener(canvas, 'wheel', onWheel, { passive: false })
  onScopeDispose(() => {
    clearTimeout(settling)
    frames.cancel()
  })
}

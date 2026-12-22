import { useEventListener } from '@vueuse/core'
import type { Ref } from 'vue'

import type { Editor } from '@kalka/core/editor'

import type { GestureSession } from '#vue/canvas/gestures/session'
import { handlePanMove, panDrag } from '#vue/shared/input/pan'

/** The mouse events a finger stands in for, so every tool works by touch. */
interface MouseHandlers {
  press: (event: MouseEvent) => void
  move: (event: MouseEvent) => void
  release: () => void
}

/** What the fingers on the canvas are doing. */
type Touching =
  | { mode: 'none' }
  | { mode: 'tool' }
  | { mode: 'pan' }
  /** Two fingers: how far apart they started, the zoom then, and the point between them. */
  | { mode: 'pinch'; spread: number; zoom: number; x: number; y: number }

function asMouse(type: 'mousedown' | 'mousemove', finger: Touch): MouseEvent {
  const { clientX, clientY, screenX, screenY } = finger
  const at = { clientX, clientY, screenX, screenY }
  return new MouseEvent(type, { ...at, button: 0, buttons: 1, bubbles: true })
}

/**
 * Touch on the canvas: one finger uses the active tool, or drags the canvas with the hand; two
 * pan and zoom it, and the one that stays down goes on panning.
 */
export function useTouchNavigation(
  canvas: Ref<HTMLCanvasElement | null>,
  editor: Editor,
  session: GestureSession,
  mouse: MouseHandlers
) {
  let touching: Touching = { mode: 'none' }

  function stop() {
    const { mode } = touching
    touching = { mode: 'none' }
    if (mode === 'tool') mouse.release()
    else if (mode === 'pan') session.release()
  }

  function between(a: Touch, b: Touch) {
    const { left = 0, top = 0 } = canvas.value?.getBoundingClientRect() ?? {}
    return {
      spread: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      x: (a.clientX + b.clientX) / 2 - left,
      y: (a.clientY + b.clientY) / 2 - top
    }
  }

  function startPan(finger: Touch) {
    touching = { mode: 'pan' }
    session.start(panDrag(finger, editor))
  }

  function onStart(fingers: Touch[]) {
    const [first, second] = fingers
    if (fingers.length === 2) {
      stop()
      touching = { mode: 'pinch', zoom: editor.state.zoom, ...between(first, second) }
    } else if (fingers.length === 1 && editor.state.activeTool === 'HAND') {
      startPan(first)
    } else if (fingers.length === 1) {
      touching = { mode: 'tool' }
      mouse.press(asMouse('mousedown', first))
    }
  }

  function onMove(fingers: Touch[]) {
    const [first, second] = fingers
    if (touching.mode === 'pinch' && fingers.length === 2) {
      const { spread, x, y } = between(first, second)
      editor.setHoveredNode(null)
      if (touching.spread > 0) {
        const zoom = (touching.zoom * spread) / touching.spread
        editor.setZoomAroundPoint(zoom, touching.x, touching.y)
        editor.pan(x - touching.x, y - touching.y)
      }
      touching = { ...touching, x, y }
      editor.requestRepaint()
    } else if (touching.mode === 'tool' && fingers.length === 1) {
      mouse.move(asMouse('mousemove', first))
    } else if (session.drag.value?.type === 'pan' && fingers.length === 1) {
      handlePanMove(session.drag.value, first, editor)
    }
  }

  function onEnd(fingers: Touch[]) {
    if (fingers.length === 0) stop()
    else if (fingers.length === 1 && touching.mode !== 'tool') startPan(fingers[0])
  }

  function listen(
    names: Array<'touchstart' | 'touchmove' | 'touchend' | 'touchcancel'>,
    handle: (fingers: Touch[]) => void
  ) {
    useEventListener(
      canvas,
      names,
      (event) => {
        event.preventDefault()
        handle(Array.from(event.touches))
      },
      { passive: false }
    )
  }
  listen(['touchstart'], onStart)
  listen(['touchmove'], onMove)
  listen(['touchend', 'touchcancel'], onEnd)
}

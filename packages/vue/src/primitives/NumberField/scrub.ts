import { useEventListener } from '@vueuse/core'

/** How far, in pixels, a press travels before it is a drag and no longer a click. */
const DRAG_THRESHOLD = 2

/** How a press ended: without a drag, after one, or taken away by the browser. */
export type ScrubEnd = 'click' | 'drop' | 'cancel'

interface ScrubHandlers {
  /** The press has become a drag. Returning `false` refuses it, and it is asked again. */
  start: () => boolean
  /** The drag went `distance` pixels further right, or left when negative. */
  move: (distance: number) => void
  end: (how: ScrubEnd) => void
}

/** Follows one press at a time from `press` to its end, wherever the pointer goes meanwhile. */
export function createScrub({ start, move, end }: ScrubHandlers) {
  let release: (() => void) | undefined

  /** Lets go of the pointer without reporting an end. */
  function stop() {
    release?.()
    release = undefined
  }

  function press({ clientX: startX, currentTarget, pointerId }: PointerEvent) {
    stop()
    const element = currentTarget instanceof Element ? currentTarget : undefined
    const surface = element ?? document
    let lastX = startX
    let dragging = false

    function follow({ clientX }: PointerEvent) {
      const distance = clientX - lastX
      lastX = clientX
      if (!dragging) {
        if (Math.abs(clientX - startX) <= DRAG_THRESHOLD || !start()) return
        dragging = true
        document.body.style.cursor = 'ew-resize'
      }
      move(distance)
    }

    function finish(how: ScrubEnd) {
      stop()
      end(how)
    }

    /** Other pointers can touch the field during a drag. */
    const own = (handle: (event: PointerEvent) => void) => (event: PointerEvent) => {
      if (event.pointerId === pointerId) handle(event)
    }

    element?.setPointerCapture(pointerId)
    const stopListening = [
      useEventListener(surface, 'pointermove', own(follow)),
      useEventListener(
        surface,
        'pointerup',
        own(() => finish(dragging ? 'drop' : 'click'))
      ),
      useEventListener(
        surface,
        'pointercancel',
        own(() => finish('cancel'))
      )
    ]
    release = () => {
      for (const stopListener of stopListening) stopListener()
      if (element?.hasPointerCapture(pointerId)) element.releasePointerCapture(pointerId)
      document.body.style.cursor = ''
    }
  }

  return { press, stop }
}

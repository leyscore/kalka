import { useEventListener, useResizeObserver, useScroll } from '@vueuse/core'
import { computed, onScopeDispose, toRef, watch, type MaybeRefOrGetter } from 'vue'

interface TailFollowingOptions {
  viewport: () => HTMLElement | undefined
  content: MaybeRefOrGetter<HTMLElement | null>
  /** A message was just sent, which brings the end back into view wherever the person was. */
  sent: () => boolean
}

const SCROLL_KEYS = new Set(['ArrowDown', 'ArrowUp', 'End', 'Home', 'PageDown', 'PageUp', 'Space'])

/**
 * Keeps the end of a growing transcript in view. Following is a mode the person controls, not a
 * distance from the end: scrolling away stops it, scrolling back to the end or asking resumes it.
 */
export function useTailFollowing(options: TailFollowingOptions) {
  const viewport = toRef(options.viewport)
  const content = toRef(options.content)

  /**
   * `reading` holds still. `scrolling` is a gesture under way, which ends in `reading` unless it
   * reaches the end; a scroll that no gesture started never changes the mode.
   */
  let mode: 'following' | 'scrolling' | 'reading' = 'following'
  let followOnceStill = false
  let frame = 0

  const { arrivedState, measure } = useScroll(viewport, {
    onScroll: () => {
      if (mode === 'scrolling') followOnceStill = arrivedState.bottom
    },
    onStop: () => {
      if (mode === 'scrolling') mode = followOnceStill ? 'following' : 'reading'
    }
  })

  const follows = () => mode === 'following' || (mode === 'scrolling' && followOnceStill)

  function toEnd() {
    frame = 0
    const element = viewport.value
    if (!element || !follows()) return
    element.scrollTop = element.scrollHeight
    measure()
  }
  function keepUp() {
    if (follows() && frame === 0) frame = requestAnimationFrame(toEnd)
  }
  function followTail() {
    mode = 'following'
    keepUp()
  }
  function startGesture() {
    mode = 'scrolling'
    followOnceStill = false
  }

  useEventListener(viewport, ['wheel', 'touchmove'], startGesture, { passive: true })
  useEventListener(viewport, 'keydown', (event: KeyboardEvent) => {
    if (SCROLL_KEYS.has(event.code)) startGesture()
  })
  // Dragging the scrollbar presses the viewport itself; a click on the content is not a scroll.
  useEventListener(viewport, 'pointerdown', (event: PointerEvent) => {
    if (event.target === event.currentTarget) startGesture()
  })
  // Opening reasoning or a tool call is reading, not new output: following would pin the end on
  // every frame of the animation and slide the opened content away.
  useEventListener(
    content,
    'click',
    ({ target }: MouseEvent) => {
      if (target instanceof Element && target.closest('[aria-expanded]')) mode = 'reading'
    },
    { capture: true }
  )

  useResizeObserver([viewport, content], () => {
    keepUp()
    measure()
  })
  watch(viewport, keepUp, { flush: 'post' })
  watch(options.sent, (sent) => {
    if (sent) followTail()
  })
  onScopeDispose(() => cancelAnimationFrame(frame))

  return { atEnd: computed(() => arrivedState.bottom), followTail }
}

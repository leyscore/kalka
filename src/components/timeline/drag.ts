import { FINE_TIME_STEP, snapTime, TIME_STEP } from '@/app/timeline/tracks'

/** How far the pointer goes before a press is a drag, in pixels. */
const SLACK = 3

/**
 * Follows a press on something in a lane. `move` is told how much time the pointer went over, as
 * steps of the timeline, and whether it was let go; Alt takes finer steps.
 */
export function dragTime(
  event: PointerEvent,
  length: number,
  move: (moved: number, isDone: boolean) => void
): void {
  const { currentTarget: grabbed, clientX: from } = event
  if (event.button !== 0 || !(grabbed instanceof HTMLElement)) return
  const lane = grabbed.closest<HTMLElement>('[data-slot="lane"]')
  if (!lane) return
  event.stopPropagation()
  grabbed.setPointerCapture(event.pointerId)
  const listening = new AbortController()
  const { signal } = listening
  let isDragged = false

  function follow({ clientX, altKey }: PointerEvent, isDone: boolean) {
    isDragged ||= Math.abs(clientX - from) > SLACK
    if (!isDragged || !lane) return
    const moved = ((clientX - from) / lane.clientWidth) * length
    const step = altKey ? FINE_TIME_STEP : TIME_STEP
    move(Math.sign(moved) * snapTime(Math.abs(moved), step), isDone)
  }
  grabbed.addEventListener('pointermove', (moved) => follow(moved, false), { signal })
  grabbed.addEventListener(
    'pointerup',
    (released) => {
      listening.abort()
      follow(released, true)
    },
    { signal }
  )
  grabbed.addEventListener(
    'pointercancel',
    () => {
      listening.abort()
      if (isDragged) move(0, true)
    },
    { signal }
  )
}

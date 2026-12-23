import { IS_BROWSER } from '@/constants'

/** How long after the last movement a gesture may still go on: fingers pause between two scrolls. */
const REST_MS = 400
const CHECK_MS = 100

let pressed = false
let lastMoveAt = -Infinity

const isAtRest = () => !pressed && performance.now() - lastMoveAt >= REST_MS

/** Has the gestures told to `target` count. */
export function followGestures(target: EventTarget): void {
  const on = (names: readonly string[], listen: () => void) => {
    for (const name of names)
      target.addEventListener(name, listen, { capture: true, passive: true })
  }
  on(['pointerdown'], () => {
    pressed = true
  })
  // A press that ends outside the window tells no `pointerup`.
  on(['pointerup', 'pointercancel', 'blur'], () => {
    if (pressed) lastMoveAt = performance.now()
    pressed = false
  })
  on(['wheel'], () => {
    lastMoveAt = performance.now()
  })
}

if (IS_BROWSER) followGestures(window)

/**
 * Puts `task` off while somebody is dragging, scrolling or zooming, `maxWaitMs` at the latest.
 * Work that holds the app still, such as writing a large document, runs through here: started in
 * the middle of a drag, it stops the layer under the pointer. Asked again while it waits, the
 * task still runs once, and no later.
 */
export function createGestureRest(task: () => void, maxWaitMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined

  function check(latest: number): void {
    timer = undefined
    if (isAtRest() || performance.now() >= latest) task()
    else timer = setTimeout(() => check(latest), CHECK_MS)
  }

  return {
    run(): void {
      if (timer === undefined) check(performance.now() + maxWaitMs)
    },
    cancel(): void {
      clearTimeout(timer)
      timer = undefined
    }
  }
}

/** Resolves once nobody is dragging, scrolling or zooming, after `maxWaitMs` at the latest. */
export function gestureRest(maxWaitMs: number): Promise<void> {
  return new Promise((resolve) => {
    createGestureRest(resolve, maxWaitMs).run()
  })
}

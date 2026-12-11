import { onScopeDispose, watch } from 'vue'
import type { WatchSource } from 'vue'

import type { FrameScheduler } from '#vue/canvas/frame-request'

import { provideUpdateHold } from './context'

/** How long a hold lasts where no frame comes, as in a hidden window. */
const HOLD_LIMIT_MS = 250

const animationFrames: FrameScheduler = {
  onNextFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (handle) => cancelAnimationFrame(handle)
}

export interface UpdatesAfterPaintOptions {
  /** Whether this change may wait; a change that may not updates the subtree at once. */
  canHold?: () => boolean
  /** The page's frame callbacks by default. */
  display?: FrameScheduler
}

/**
 * Has everything below the calling component update after the frame that follows a change of
 * `source` has reached the screen, instead of before it: what answers the change elsewhere, such
 * as the canvas drawing a selection, is seen first. The subtree is one frame late, never stale
 * for longer.
 */
export function useUpdatesAfterPaint(
  source: WatchSource,
  { canHold = () => true, display = animationFrames }: UpdatesAfterPaintOptions = {}
): void {
  const updates = provideUpdateHold()
  let frame = 0
  let painted: ReturnType<typeof setTimeout> | undefined
  let limit: ReturnType<typeof setTimeout> | undefined

  function release() {
    display.cancelFrame(frame)
    clearTimeout(painted)
    clearTimeout(limit)
    updates.release()
  }

  watch(
    source,
    () => {
      if (updates.isHeld() || !canHold()) return
      updates.hold()
      // A task queued from a frame callback runs once that frame is painted.
      frame = display.onNextFrame(() => {
        painted = setTimeout(release, 0)
      })
      limit = setTimeout(release, HOLD_LIMIT_MS)
    },
    { flush: 'sync' }
  )
  onScopeDispose(release)
}

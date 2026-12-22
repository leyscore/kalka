import type { Size } from '@kalka/scene-graph/primitives'

import type { ViewportTransform } from '#core/geometry'

/** How long an animated zoom (fit, zoom to selection, next frame) takes. */
const GLIDE_MS = 280

/** Without a frame clock, or for a person who asked for less motion, the view jumps. */
function canGlide() {
  if (typeof requestAnimationFrame !== 'function') return false
  return !(
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/** The canvas point in the middle of a view. */
const middleOf = ({ panX, panY, zoom }: ViewportTransform, view: Size) => ({
  x: (view.width / 2 - panX) / zoom,
  y: (view.height / 2 - panY) / zoom
})

/**
 * Moves the view smoothly: the zoom changes at a steady rate and the view's middle travels with
 * it, so the move reads as one camera motion. One glide runs at a time.
 */
export function createViewportGlide(show: (viewport: ViewportTransform) => void) {
  let frame: number | null = null

  function stop() {
    if (frame !== null) cancelAnimationFrame(frame)
    frame = null
  }

  function start(from: ViewportTransform, to: ViewportTransform, view: Size) {
    stop()
    if (!canGlide()) {
      show(to)
      return
    }
    const origin = middleOf(from, view)
    const goal = middleOf(to, view)
    const startedAt = performance.now()
    const advance = (now: number) => {
      const progress = (now - startedAt) / GLIDE_MS
      if (progress >= 1) {
        frame = null
        show(to)
        return
      }
      const eased = 1 - (1 - progress) ** 3
      const zoom = from.zoom * (to.zoom / from.zoom) ** eased
      const x = origin.x + (goal.x - origin.x) * eased
      const y = origin.y + (goal.y - origin.y) * eased
      show({ zoom, panX: view.width / 2 - x * zoom, panY: view.height / 2 - y * zoom })
      frame = requestAnimationFrame(advance)
    }
    frame = requestAnimationFrame(advance)
  }

  return { start, stop }
}

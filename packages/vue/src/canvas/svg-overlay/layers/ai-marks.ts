import { AI_DONE_DURATION_MS, SELECTION_COLOR } from '@kalka/core/constants'
import type { Color } from '@kalka/scene-graph/primitives'

import { highlightRing, type Flash } from '#vue/canvas/svg-overlay/layers/flashes'
import type { OverlayContext } from '#vue/canvas/svg-overlay/layers/selection'
import { css, type OverlayShape } from '#vue/canvas/svg-overlay/shapes'

const DONE_GREEN: Color = { r: 0.16, g: 0.73, b: 0.36, a: 1 }
/** Time a working agent's ring takes to fade and come back. */
export const PULSE_MS = 1500

/** What an agent is doing: layers it works on pulse, layers it finished glow once. */
export interface AIMarks {
  active: Iterable<string>
  done: readonly Flash[]
  /** The system asks for reduced motion: marks hold steady instead of pulsing and fading. */
  still?: boolean
}

/** The ring of a mark that holds steady, at the middle of the pulse's range. */
const STILL_ACTIVE_ALPHA = 0.55

/** The AI activity marks at `now`, on the `performance.now()` clock, as the Skia pass drew them. */
export function aiMarksLayer(context: OverlayContext, marks: AIMarks, now: number): OverlayShape[] {
  const shapes: OverlayShape[] = []
  const phase = (now % PULSE_MS) / PULSE_MS
  const pulse = marks.still
    ? STILL_ACTIVE_ALPHA
    : 0.3 + 0.5 * (0.5 + 0.5 * Math.sin(phase * Math.PI * 2))
  for (const nodeId of marks.active)
    shapes.push(...highlightRing(context, nodeId, css(SELECTION_COLOR, pulse)))
  // Backwards, as the Skia loop walks the list.
  for (let i = marks.done.length - 1; i >= 0; i--) {
    const flash = marks.done[i]
    const elapsed = now - flash.startTime
    if (elapsed > AI_DONE_DURATION_MS) continue
    const opacity = marks.still ? 1 : glowOpacity(elapsed / AI_DONE_DURATION_MS)
    shapes.push(...highlightRing(context, flash.nodeId, css(DONE_GREEN, opacity)))
  }
  return shapes
}

/** A finished layer's glow over its life `t` in 0–1: it rises over the first 30%, then fades. */
function glowOpacity(t: number): number {
  return t < 0.3 ? t / 0.3 : 1 - (t - 0.3) / 0.7
}

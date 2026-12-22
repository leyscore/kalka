import { arrowCapOverflow } from '../arrow-caps'
import type { Effect, Stroke, StrokeCap, VectorNetwork } from '../types'

/** Effects that paint past the layer's edge; the others stay inside or act on the backdrop. */
const SPILLING_EFFECTS: ReadonlySet<Effect['type']> = new Set([
  'DROP_SHADOW',
  'LAYER_BLUR',
  'FOREGROUND_BLUR'
])

/** How much of a stroke's weight falls outside the layer's edge. */
export function outsideWeight({ align, weight }: Stroke): number {
  if (align === 'OUTSIDE') return weight
  return align === 'CENTER' ? weight / 2 : 0
}

/** How far the visible strokes and their arrowheads reach past the layer's box. */
export function strokeOverflow(
  strokes?: Stroke[],
  fallbackCap?: StrokeCap,
  network?: VectorNetwork | null
): number {
  let overflow = arrowCapOverflow(strokes, fallbackCap, network)
  for (const stroke of strokes ?? []) {
    if (stroke.visible) overflow = Math.max(overflow, outsideWeight(stroke))
  }
  return overflow
}

/** How far the visible shadows and blurs reach past each side of the layer's box. */
export function effectOverflow(effects?: Effect[]) {
  const reach = { left: 0, right: 0, top: 0, bottom: 0 }
  for (const { visible, type, radius, spread, offset } of effects ?? []) {
    if (!visible || !SPILLING_EFFECTS.has(type)) continue
    const blur = radius + spread
    reach.left = Math.max(reach.left, blur + Math.max(0, -offset.x))
    reach.right = Math.max(reach.right, blur + Math.max(0, offset.x))
    reach.top = Math.max(reach.top, blur + Math.max(0, -offset.y))
    reach.bottom = Math.max(reach.bottom, blur + Math.max(0, offset.y))
  }
  return reach
}

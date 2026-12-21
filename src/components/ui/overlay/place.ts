import { clamp } from 'es-toolkit/math'

import type { Size, Vector } from '@kalka/scene-graph/primitives'

export type TipSide = 'top' | 'bottom' | 'left' | 'right'

/** Gap between a tooltip and what it describes. */
export const TIP_GAP = 4
/** The least room kept between a tooltip and the window's edges. */
export const TIP_MARGIN = 8

interface Box {
  left: number
  top: number
  width: number
  height: number
}

/**
 * Where a tooltip of `size` goes beside `anchor`, centered along the side it takes, then pushed
 * back inside the window when it would cross an edge. It never flips sides: the side is a
 * choice of the layout, such as a toolbar's tooltips pointing away from the canvas edge.
 */
export function placeTip(anchor: Box, size: Size, side: TipSide, window: Size): Vector {
  const across = side === 'top' || side === 'bottom'
  let x: number
  let y: number
  if (across) {
    x = anchor.left + (anchor.width - size.width) / 2
    y = side === 'top' ? anchor.top - size.height - TIP_GAP : anchor.top + anchor.height + TIP_GAP
  } else {
    y = anchor.top + (anchor.height - size.height) / 2
    x = side === 'left' ? anchor.left - size.width - TIP_GAP : anchor.left + anchor.width + TIP_GAP
  }
  return {
    x: clamp(x, TIP_MARGIN, window.width - size.width - TIP_MARGIN),
    y: clamp(y, TIP_MARGIN, window.height - size.height - TIP_MARGIN)
  }
}

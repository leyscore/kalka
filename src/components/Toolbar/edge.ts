import { computed, inject, provide, type ComputedRef, type InjectionKey } from 'vue'

import type { ToolbarEdge } from '@/app/shell/workspace/layout'

export type ToolbarPopoverSide = 'top' | 'bottom' | 'left' | 'right'

/** Menus and tips open away from the edge the toolbar sits on, over the canvas. */
export const TOOLBAR_POPOVER_SIDE: Record<ToolbarEdge, ToolbarPopoverSide> = {
  bottom: 'top',
  top: 'bottom',
  left: 'right',
  right: 'left'
}

const POPOVER_SIDE_KEY: InjectionKey<ComputedRef<ToolbarPopoverSide>> =
  Symbol('toolbar-popover-side')

export function provideToolbarPopoverSide(side: ComputedRef<ToolbarPopoverSide>): void {
  provide(POPOVER_SIDE_KEY, side)
}

/** Where a toolbar button opens its menu or tip; above it, as on mobile, outside the desktop bar. */
export function useToolbarPopoverSide(): ComputedRef<ToolbarPopoverSide> {
  return inject(
    POPOVER_SIDE_KEY,
    computed(() => 'top' as const)
  )
}

/** The edge of `area` nearest to a point, in client coordinates. */
export function nearestEdge(area: DOMRect, x: number, y: number): ToolbarEdge {
  const distances: [ToolbarEdge, number][] = [
    ['bottom', area.bottom - y],
    ['top', y - area.top],
    ['left', x - area.left],
    ['right', area.right - x]
  ]
  let nearest = distances[0]
  for (const candidate of distances) if (candidate[1] < nearest[1]) nearest = candidate
  return nearest[0]
}

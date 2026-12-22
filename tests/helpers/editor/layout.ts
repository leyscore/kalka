import type { LayerPlan } from './session'

/** Where a layer is in its parent, and its size. */
export function place(x: number, y: number, width: number, height: number) {
  return { x, y, width, height }
}

/** The same padding on the four sides of an auto layout frame. */
export function evenPadding(size: number) {
  return { paddingTop: size, paddingRight: size, paddingBottom: size, paddingLeft: size }
}

/** A frame as big as what it holds, both ways. */
export const HUGS_BOTH = { primaryAxisSizing: 'HUG', counterAxisSizing: 'HUG' } as const

/** A grey box, the usual thing to lay out. */
export function box(name: string, width: number, height: number, x = 0, y = 0) {
  return { type: 'RECTANGLE', name, x, y, width, height } satisfies LayerPlan
}

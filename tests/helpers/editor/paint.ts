import type { Fill } from '@kalka/scene-graph'

/** An opaque, visible solid paint. */
export function solidPaint(r: number, g: number, b: number): Fill {
  return { type: 'SOLID', color: { r, g, b, a: 1 }, opacity: 1, visible: true }
}

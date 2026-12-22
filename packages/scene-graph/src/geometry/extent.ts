import type { Rect } from '../primitives'

/** A box by its edges, in canvas coordinates. */
export interface VisualBounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** The smallest box around the points, rectangles and boxes added to it. */
export class Extent {
  private minX = Infinity
  private minY = Infinity
  private maxX = -Infinity
  private maxY = -Infinity

  get isEmpty(): boolean {
    return this.minX === Infinity
  }

  addEdges(left: number, top: number, right: number, bottom: number): void {
    this.minX = Math.min(this.minX, left, right)
    this.minY = Math.min(this.minY, top, bottom)
    this.maxX = Math.max(this.maxX, left, right)
    this.maxY = Math.max(this.maxY, top, bottom)
  }

  addPoint(x: number, y: number): void {
    this.minX = Math.min(this.minX, x)
    this.minY = Math.min(this.minY, y)
    this.maxX = Math.max(this.maxX, x)
    this.maxY = Math.max(this.maxY, y)
  }

  addBounds(bounds: VisualBounds): void {
    this.addEdges(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY)
  }

  toBounds(): VisualBounds {
    return { minX: this.minX, minY: this.minY, maxX: this.maxX, maxY: this.maxY }
  }

  /** The box as a rectangle; an empty one sits at the origin with no size. */
  toRect(): Rect {
    if (this.isEmpty) return { x: 0, y: 0, width: 0, height: 0 }
    return {
      x: this.minX,
      y: this.minY,
      width: this.maxX - this.minX,
      height: this.maxY - this.minY
    }
  }
}

/** The box around every rectangle, or an empty one at the origin when there are none. */
export function computeBounds(items: Iterable<Rect>): Rect {
  const extent = new Extent()
  for (const { x, y, width, height } of items) extent.addEdges(x, y, x + width, y + height)
  return extent.toRect()
}

/** The box around both, where a missing one adds nothing. */
export function unionVisualBounds(
  a: VisualBounds | null,
  b: VisualBounds | null
): VisualBounds | null {
  if (!a || !b) return a ?? b
  const extent = new Extent()
  extent.addBounds(a)
  extent.addBounds(b)
  return extent.toBounds()
}

/** The area two boxes share, or null when they only touch or lie apart. */
export function intersectVisualBounds(a: VisualBounds, b: VisualBounds): VisualBounds | null {
  const shared = {
    minX: Math.max(a.minX, b.minX),
    minY: Math.max(a.minY, b.minY),
    maxX: Math.min(a.maxX, b.maxX),
    maxY: Math.min(a.maxY, b.maxY)
  }
  return shared.minX < shared.maxX && shared.minY < shared.maxY ? shared : null
}

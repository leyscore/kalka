import type { Rect } from '@kalka/scene-graph/primitives'

export const right = ({ x, width }: Rect): number => x + width
export const bottom = ({ y, height }: Rect): number => y + height

/** What two boxes share, which is empty but not null when they only touch. */
export function sharedBox(a: Rect, b: Rect): Rect | null {
  const [x, y] = [Math.max(a.x, b.x), Math.max(a.y, b.y)]
  const width = Math.min(right(a), right(b)) - x
  const height = Math.min(bottom(a), bottom(b)) - y
  return width < 0 || height < 0 ? null : { x, y, width, height }
}

/** Whether two boxes overlap or come closer to each other than `gap`. */
export function areClose(a: Rect, b: Rect, gap: number): boolean {
  const near = (first: Rect, second: Rect) =>
    first.x < right(second) + gap && first.y < bottom(second) + gap
  return near(a, b) && near(b, a)
}

export function insetBox({ x, y, width, height }: Rect, by: number): Rect {
  const inner = (length: number) => Math.max(0, length - by * 2)
  return { x: x + by, y: y + by, width: inner(width), height: inner(height) }
}

/** Moves a box of `size` that would start at (`x`, `y`) inside `area`, onto whole pixels. */
export function placeInside(
  area: Rect,
  x: number,
  y: number,
  size: Pick<Rect, 'width' | 'height'>
): Rect {
  return {
    ...size,
    x: Math.round(Math.min(Math.max(x, area.x), right(area) - size.width)),
    y: Math.round(Math.min(Math.max(y, area.y), bottom(area) - size.height))
  }
}

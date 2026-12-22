import type { Vector } from '@kalka/scene-graph/primitives'

/** A cubic Bézier curve in absolute points: its two ends and the handles that pull it. */
export interface CubicPoints {
  p0: Vector
  cp1: Vector
  cp2: Vector
  p3: Vector
}

/** Two extrema closer than this in `t`, or a coefficient smaller than it, count as nothing. */
const NEGLIGIBLE = 1e-12

/** The point at `t` (0 to 1) of the curve with these ends and handles. */
export function evalCubic(
  p0x: number,
  p0y: number,
  p1x: number,
  p1y: number,
  p2x: number,
  p2y: number,
  p3x: number,
  p3y: number,
  t: number
): Vector {
  const rest = 1 - t
  const fromStart = rest * rest * rest
  const fromFirstHandle = 3 * (rest * rest) * t
  const fromSecondHandle = 3 * rest * (t * t)
  const fromEnd = t * t * t
  return {
    x: fromStart * p0x + fromFirstHandle * p1x + fromSecondHandle * p2x + fromEnd * p3x,
    y: fromStart * p0y + fromFirstHandle * p1y + fromSecondHandle * p2y + fromEnd * p3y
  }
}

export function pointOnCubic({ p0, cp1, cp2, p3 }: CubicPoints, t: number): Vector {
  return evalCubic(p0.x, p0.y, cp1.x, cp1.y, cp2.x, cp2.y, p3.x, p3.y, t)
}

/** The curve's two parts on either side of `t`, which together draw the same line. */
export function splitCubicAt(
  p0: Vector,
  cp1: Vector,
  cp2: Vector,
  p3: Vector,
  t: number
): { left: CubicPoints; right: CubicPoints } {
  const between = (a: Vector, b: Vector): Vector => ({
    x: (1 - t) * a.x + t * b.x,
    y: (1 - t) * a.y + t * b.y
  })
  const start = between(p0, cp1)
  const middle = between(cp1, cp2)
  const end = between(cp2, p3)
  const arriving = between(start, middle)
  const leaving = between(middle, end)
  const cut = between(arriving, leaving)
  return {
    left: { p0: { x: p0.x, y: p0.y }, cp1: start, cp2: arriving, p3: cut },
    right: { p0: { ...cut }, cp1: leaving, cp2: end, p3: { x: p3.x, y: p3.y } }
  }
}

/**
 * Where the curve turns back along one axis: the `t` strictly between its ends at which its
 * derivative, `3(at² + bt + c)`, is zero.
 */
export function cubicExtrema(p0: number, p1: number, p2: number, p3: number): number[] {
  const a = -p0 + 3 * p1 - 3 * p2 + p3
  const b = 2 * (p0 - 2 * p1 + p2)
  const c = -p0 + p1
  const inside = (t: number) => t > 0 && t < 1

  if (Math.abs(a) < NEGLIGIBLE) return Math.abs(b) > NEGLIGIBLE ? [-c / b].filter(inside) : []

  const discriminant = b * b - 4 * a * c
  if (discriminant < 0) return []
  const root = Math.sqrt(discriminant)
  const first = (-b + root) / (2 * a)
  const second = (-b - root) / (2 * a)
  const distinct = Math.abs(second - first) > NEGLIGIBLE
  return (distinct ? [first, second] : [first]).filter(inside)
}

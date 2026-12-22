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

/** The point at `t`, from 0 at one end to 1 at the other. */
export function pointOnCubic({ p0, cp1, cp2, p3 }: CubicPoints, t: number): Vector {
  const rest = 1 - t
  const fromStart = rest * rest * rest
  const fromFirstHandle = 3 * (rest * rest) * t
  const fromSecondHandle = 3 * rest * (t * t)
  const fromEnd = t * t * t
  const along = (axis: 'x' | 'y') =>
    fromStart * p0[axis] +
    fromFirstHandle * cp1[axis] +
    fromSecondHandle * cp2[axis] +
    fromEnd * p3[axis]
  return { x: along('x'), y: along('y') }
}

/** The curve's two parts on either side of `t`, which together draw the same line. */
export function splitCubicAt({ p0, cp1, cp2, p3 }: CubicPoints, t: number) {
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
  const left: CubicPoints = { p0: { x: p0.x, y: p0.y }, cp1: start, cp2: arriving, p3: cut }
  const right: CubicPoints = { p0: { ...cut }, cp1: leaving, cp2: end, p3: { x: p3.x, y: p3.y } }
  return { left, right }
}

/**
 * Where the curve turns back along an axis: the `t` strictly between its ends at which its
 * derivative, `3(at² + bt + c)`, is zero.
 */
export function cubicExtrema(curve: CubicPoints, axis: 'x' | 'y'): number[] {
  const { p0, cp1, cp2, p3 } = curve
  const a = -p0[axis] + 3 * cp1[axis] - 3 * cp2[axis] + p3[axis]
  const b = 2 * (p0[axis] - 2 * cp1[axis] + cp2[axis])
  const c = -p0[axis] + cp1[axis]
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

import type { Vector } from './primitives'

/**
 * A transform as three rows of three numbers, one after the other, as CanvasKit stores them. A
 * point is a column on its right: the first two columns turn, scale and skew, the third moves.
 */
export type Mat3 = number[]

function identity(): Mat3 {
  return [1, 0, 0, 0, 1, 0, 0, 0, 1]
}

/** One number of a product: a row of the outer transform against a column of the inner one. */
function cell(outer: Mat3, row: number, inner: Mat3, column: number): number {
  const start = row * 3
  return (
    outer[start] * inner[column] +
    outer[start + 1] * inner[column + 3] +
    outer[start + 2] * inner[column + 6]
  )
}

function compose(outer: Mat3, inner: Mat3): Mat3 {
  return [
    cell(outer, 0, inner, 0),
    cell(outer, 0, inner, 1),
    cell(outer, 0, inner, 2),
    cell(outer, 1, inner, 0),
    cell(outer, 1, inner, 1),
    cell(outer, 1, inner, 2),
    cell(outer, 2, inner, 0),
    cell(outer, 2, inner, 1),
    cell(outer, 2, inner, 2)
  ]
}

/** The transforms as one, always a new matrix. The last one applies to a point first. */
function multiply(...transforms: Mat3[]): Mat3 {
  const [outermost, ...inner] = transforms
  if (transforms.length === 0) return identity()
  return inner.length === 0 ? [...outermost] : inner.reduce(compose, outermost)
}

function translated(dx: number, dy: number): Mat3 {
  return [1, 0, dx, 0, 1, dy, 0, 0, 1]
}

/** A turn about a pivot, clockwise on screen. */
function rotated(radians: number, pivotX = 0, pivotY = 0): Mat3 {
  const sin = Math.sin(radians)
  const cos = Math.cos(radians)
  const x = sin * pivotY + (1 - cos) * pivotX
  const y = -sin * pivotX + (1 - cos) * pivotY
  return [cos, -sin, x, sin, cos, y, 0, 0, 1]
}

/** A resize that leaves the pivot in place. */
function scaled(scaleX: number, scaleY: number, pivotX = 0, pivotY = 0): Mat3 {
  return [scaleX, 0, pivotX - scaleX * pivotX, 0, scaleY, pivotY - scaleY * pivotY, 0, 0, 1]
}

/** The transform that undoes this one, or null when it flattens everything onto a line. */
function invert(matrix: Mat3): Mat3 | null {
  const [a, b, c, d, e, f, g, h, i] = matrix
  const determinant = a * e * i + b * f * g + c * d * h - c * e * g - b * d * i - a * f * h
  if (!determinant) return null
  const cofactors = [
    e * i - f * h,
    c * h - b * i,
    b * f - c * e,
    f * g - d * i,
    a * i - c * g,
    c * d - a * f,
    d * h - e * g,
    b * g - a * h,
    a * e - b * d
  ]
  return cofactors.map((cofactor) => cofactor / determinant)
}

function mapPoint(matrix: Mat3, { x, y }: Vector): Vector {
  const [a, b, c, d, e, f, g, h, i] = matrix
  const depth = g * x + h * y + i
  return { x: (a * x + b * y + c) / depth, y: (d * x + e * y + f) / depth }
}

/** Maps a movement, which a matrix turns and scales but does not shift. */
function mapVector([xx, yx, , xy, yy]: Mat3, { x, y }: Vector): Vector {
  return { x: xx * x + yx * y, y: xy * x + yy * y }
}

/** Maps points given as `x, y, x, y, …`, and gives them back the same way. */
function mapPoints(matrix: Mat3, coordinates: number[]): number[] {
  if (coordinates.length % 2 !== 0) throw new Error('mapPoints needs a y for every x')
  const mapped: number[] = []
  for (let index = 0; index < coordinates.length; index += 2) {
    const { x, y } = mapPoint(matrix, { x: coordinates[index], y: coordinates[index + 1] })
    mapped.push(x, y)
  }
  return mapped
}

/** How much longer a matrix makes lengths, on average over its two axes. */
function scaleOf([xx, yx, , xy, yy]: Mat3): number {
  return Math.sqrt(Math.abs(xx * yy - yx * xy))
}

const Matrix = {
  scaleOf,
  identity,
  multiply,
  translated,
  rotated,
  scaled,
  invert,
  mapPoints,
  mapPoint,
  mapVector
}
export default Matrix

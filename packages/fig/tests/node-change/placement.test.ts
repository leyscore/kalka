import { expect, test } from 'bun:test'

import { matrix } from '#fig-tests/helpers/records'
import { nodeChangeToProps } from '#fig/node-change/index'

import type { Matrix } from '@kalka/scene-graph/primitives'

// Figma places a layer by a matrix, from its top left corner. Kalka turns and mirrors a layer about
// its centre, from the box it has before that.

type Axes = [m00: number, m01: number, m10: number, m11: number]

function place(transform: Matrix, width: number, height: number) {
  const size = { x: width, y: height }
  const {
    x = 0,
    y = 0,
    rotation = 0,
    flipX
  } = nodeChangeToProps({ type: 'INSTANCE', size, transform }, [])
  return { x, y, rotation, flipX }
}

/** The matrix of a box that is mirrored, then turned, about its centre. */
function mirrored(x: number, y: number, rotation: number, width: number, height: number): Matrix {
  const angle = (rotation * Math.PI) / 180
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  const [toCentreX, toCentreY] = [width / 2, height / 2]
  return matrix(
    x + toCentreX + cos * toCentreX - sin * toCentreY,
    y + toCentreY - sin * toCentreX - cos * toCentreY,
    [-cos, sin, sin, cos]
  )
}

test.each<[string, Axes, number]>([
  ['mirrored', [-1, 0, 0, 1], 0],
  ['upside down', [1, 0, 0, -1], 180],
  ['mirrored and turned left', [0, -1, -1, 0], -90],
  ['mirrored and turned right', [0, 1, 1, 0], 90]
])('a layer that is %s is read as such, at the same place', (_how, axes, rotation) => {
  const transform = matrix(400, 200, axes)
  const placed = place(transform, 120, 80)
  expect(placed.rotation).toBeCloseTo(rotation, 5)
  expect(placed.flipX).toBe(true)
  const back = mirrored(placed.x, placed.y, placed.rotation, 120, 80)
  for (const key of ['m00', 'm01', 'm02', 'm10', 'm11', 'm12'] as const)
    expect(back[key], key).toBeCloseTo(transform[key], 5)
})

test('the slight errors of a matrix saved by Figma do not move a layer', () => {
  const almostZero = 4.371139183945161e-8
  const axes: Axes = [-almostZero, -1, -1, almostZero]
  const placed = place(matrix(2326, 2254, axes), 955, 95.999_961_853_027_34)
  expect(placed.rotation).toBeCloseTo(-90, 5)
  expect(placed.flipX).toBe(true)
  expect(placed.x).toBeCloseTo(1800.5, 4)
  expect(placed.y).toBeCloseTo(1728.5, 4)
})

import { expect, test } from 'bun:test'

import type { Rect } from '@kalka/scene-graph/primitives'

import {
  computeMeasurementSegments,
  type MeasurementSegment
} from '#core/canvas/overlays/measurement'

type Box = [x: number, y: number, width: number, height: number]
type Line = [axis: 'x' | 'y', from: number, to: number, cross: number]

const rect = ([x, y, width, height]: Box): Rect => ({ x, y, width, height })
const measure = (a: Box, b: Box) => computeMeasurementSegments(rect(a), rect(b))
const drawn = ({ axis, from, to, cross }: MeasurementSegment): Line => [axis, from, to, cross]

// Axis, start and end of each line, and where it is drawn on the other axis.
test.each<[string, Box, Box, Line[]]>([
  [
    'down and to the right, as an L',
    [10, 10, 30, 20],
    [70, 60, 50, 40],
    [
      ['x', 40, 70, 30],
      ['y', 30, 60, 70]
    ]
  ],
  [
    'up and to the left, as an L',
    [70, 60, 50, 40],
    [10, 10, 30, 20],
    [
      ['x', 40, 70, 60],
      ['y', 30, 60, 40]
    ]
  ],
  ['beside, level with what they share', [0, 0, 30, 40], [50, 20, 30, 60], [['x', 30, 50, 30]]],
  ['below, level with what they share', [0, 0, 30, 40], [10, 65, 60, 10], [['y', 40, 65, 20]]],
  ['overlapping', [0, 0, 30, 30], [15, 10, 30, 30], []],
  ['touching', [0, 0, 30, 30], [30, 0, 30, 30], []],
  ['in the same place', [5, 5, 30, 30], [5, 5, 30, 30], []]
])('between two boxes %s', (_, a, b, lines) => {
  expect(measure(a, b).map(drawn)).toEqual(lines)
})

test('around a box in another, whichever of the two is picked', () => {
  const [inner, outer]: Box[] = [
    [15, 25, 60, 30],
    [0, 0, 100, 90]
  ]
  const lines: Line[] = [
    ['x', 0, 15, 40],
    ['x', 75, 100, 40],
    ['y', 0, 25, 45],
    ['y', 55, 90, 45]
  ]
  expect(measure(inner, outer).map(drawn)).toEqual(lines)
  expect(measure(outer, inner)).toEqual(measure(inner, outer))
  // A side they share has no distance.
  expect(measure([0, 25, 60, 30], outer).map(drawn)).toEqual([
    ['x', 60, 100, 40],
    ['y', 0, 25, 30],
    ['y', 55, 90, 30]
  ])
})

test('a distance is as precise as the boxes', () => {
  const [gap] = measure([0.5, 0, 8.25, 6], [13, 0, 4, 6])
  expect(gap).toEqual({ axis: 'x', from: 8.75, to: 13, cross: 3, value: 4.25 })
})

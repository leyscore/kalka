import { expect, test } from 'bun:test'

import type { MotionTrack } from '@kalka/dom-css/export'

import { laneCurve } from '@/components/timeline/curve'

const slide = (...ends: [number, number][]): MotionTrack => ({
  property: 'position',
  keys: ends.map((value, index) => ({ time: index * 400, value, easing: 'linear' }))
})

test('a higher value is drawn higher, along the axis that changes most', () => {
  const [far = 0, near = 0] = laneCurve(slide([5, 80], [0, 0])).heights
  expect(far).toBeLessThan(near)
  const [left = 0, right = 0] = laneCurve(slide([-80, 5], [0, 0])).heights
  expect(left).toBeGreaterThan(right)
})

test('keys of one value sit on the middle of the lane, and one key draws no line', () => {
  expect(laneCurve(slide([10, 0], [10, 0])).heights).toEqual([50, 50])
  expect(laneCurve(slide([10, 0]))).toEqual({ heights: [50], path: '' })
  expect(laneCurve(undefined)).toEqual({ heights: [], path: '' })
})

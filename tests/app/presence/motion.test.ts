import { expect, test } from 'bun:test'

import { easeOutCubic, glideAt, retarget } from '@/app/presence/motion'

const [left, right, below] = [
  { x: 10, y: 10 },
  { x: 110, y: 10 },
  { x: 110, y: 210 }
]

test('a cursor leaves fast and lands softly, on time', () => {
  const steps = [-1, 0, 0.25, 0.5, 0.75, 1, 2].map(easeOutCubic)
  expect(steps).toEqual([0, 0, 0.578125, 0.875, 0.984375, 1, 1])
  const glide = { from: left, to: below, start: 1000, duration: 200 }
  expect([900, 1000, 1100, 1200, 9000].map((now) => glideAt(glide, now))).toEqual([
    { point: left, done: false },
    { point: left, done: false },
    { point: { x: 97.5, y: 185 }, done: false },
    { point: below, done: true },
    { point: below, done: true }
  ])
})

test('a cursor sent elsewhere on its way turns from where it is', () => {
  const placed = retarget(undefined, left, 0, 200)
  expect(glideAt(placed, 0)).toEqual({ point: left, done: true })
  const going = retarget(placed, right, 0, 200)
  const { point } = glideAt(going, 100)
  const turned = retarget(going, below, 100, 200)
  expect(glideAt(turned, 100)).toEqual({ point, done: false })
  expect(glideAt(turned, 300)).toEqual({ point: below, done: true })
  // Told again where it already goes, it does not start over.
  expect(retarget(turned, { ...below }, 150, 200)).toBe(turned)
})

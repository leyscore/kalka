import { describe, expect, test } from 'bun:test'

import { cubicExtrema, pointOnCubic, splitCubicAt } from '#core/vector/curve'

const ARCH = {
  p0: { x: 0, y: 0 },
  cp1: { x: 0, y: 40 },
  cp2: { x: 100, y: 40 },
  p3: { x: 100, y: 0 }
}

describe('cubic curves', () => {
  test('run from one end to the other', () => {
    expect(pointOnCubic(ARCH, 0)).toEqual(ARCH.p0)
    expect(pointOnCubic(ARCH, 1)).toEqual(ARCH.p3)
    expect(pointOnCubic(ARCH, 0.5)).toEqual({ x: 50, y: 30 })
  })

  test('split in two parts that draw the same line', () => {
    const { left, right } = splitCubicAt(ARCH, 0.25)
    expect(left.p3).toEqual(right.p0)
    for (const t of [0, 0.3, 0.8, 1]) {
      const onLeft = pointOnCubic(left, t)
      const onRight = pointOnCubic(right, t)
      const before = pointOnCubic(ARCH, t * 0.25)
      const after = pointOnCubic(ARCH, 0.25 + t * 0.75)
      expect(Math.hypot(onLeft.x - before.x, onLeft.y - before.y)).toBeLessThan(1e-9)
      expect(Math.hypot(onRight.x - after.x, onRight.y - after.y)).toBeLessThan(1e-9)
    }
  })

  test('turn back where their slope is zero, never at their ends', () => {
    expect(cubicExtrema(ARCH, 'y')).toEqual([0.5])
    expect(cubicExtrema(ARCH, 'x')).toEqual([])
    const wave = { ...ARCH, cp1: { x: 0, y: 50 }, cp2: { x: 100, y: -50 } }
    const turns = cubicExtrema(wave, 'y')
    expect(turns).toHaveLength(2)
    expect(turns[0] + turns[1]).toBeCloseTo(1, 12)
  })
})

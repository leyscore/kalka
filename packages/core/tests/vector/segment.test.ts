import { describe, expect, test } from 'bun:test'

import { computeAccurateBounds, nearestPointOnNetwork } from '#core/vector/segment'

import { curve, line, network, square } from './networks'

describe('box around a path', () => {
  test('is empty at the origin without points', () => {
    expect(computeAccurateBounds(network([], []))).toEqual({ x: 0, y: 0, width: 0, height: 0 })
  })

  test('covers lone points and straight segments', () => {
    const path = network(
      [
        [0, 0],
        [100, 50],
        [-20, 10]
      ],
      [line(0, 1)]
    )
    expect(computeAccurateBounds(path)).toEqual({ x: -20, y: 0, width: 120, height: 50 })
  })

  test('reaches as far as the curve bulges, not to its handles', () => {
    const wave = network(
      [
        [0, 0],
        [100, 0]
      ],
      [curve(0, 1, [0, -50], [0, 50])]
    )
    const bounds = computeAccurateBounds(wave)
    expect(bounds.y).toBeCloseTo((-50 * Math.sqrt(3)) / 6, 9)
    expect(bounds.height).toBeCloseTo((50 * Math.sqrt(3)) / 3, 9)
  })
})

describe('nearest point of a path', () => {
  test('is on the nearest segment, whichever comes first', () => {
    expect(nearestPointOnNetwork({ x: 4, y: 11 }, square(), 5)).toEqual({
      t: 0.6,
      x: 4,
      y: 10,
      distance: 1,
      segmentIndex: 2
    })
  })

  test('stays on a line past its end, and on a segment without length', () => {
    const path = network(
      [
        [0, 0],
        [10, 0]
      ],
      [line(0, 1)]
    )
    expect(nearestPointOnNetwork({ x: 13, y: 4 }, path, 5)).toMatchObject({
      x: 10,
      y: 0,
      distance: 5
    })
    const dot = network([[1, 1]], [line(0, 0)])
    expect(nearestPointOnNetwork({ x: 1, y: 2 }, dot, 5)).toMatchObject({ t: 0, distance: 1 })
  })

  test('is null when the whole path is too far', () => {
    expect(nearestPointOnNetwork({ x: 5, y: 5 }, square(), 4.9)).toBeNull()
    expect(nearestPointOnNetwork({ x: 5, y: 5 }, square(), 5)?.distance).toBe(5)
  })

  test('is found on a curve far from its handles, among curves out of reach', () => {
    const arch = curve(0, 1, [0, 40], [0, 40])
    const path = network(
      [
        [0, 0],
        [100, 0],
        [900, 900]
      ],
      [curve(1, 2, [5, 0], [0, 5]), arch]
    )
    const nearest = nearestPointOnNetwork({ x: 50, y: 31 }, path, 10)
    expect(nearest?.segmentIndex).toBe(1)
    expect(nearest?.t).toBeCloseTo(0.5, 3)
    expect(nearest?.distance).toBeCloseTo(1, 6)
  })
})

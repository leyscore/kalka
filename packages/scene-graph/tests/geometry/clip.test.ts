import { describe, expect, test } from 'bun:test'

import { clipBoundsToPolygon, clipPolygon } from '#scene-graph/geometry'
import type { Vector } from '#scene-graph/primitives'

function rectangle(minX: number, minY: number, maxX: number, maxY: number): Vector[] {
  return [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY }
  ]
}

const SQUARE = rectangle(0, 0, 100, 100)
/** The middles of the square's sides. */
const DIAMOND = SQUARE.map(({ x, y }, index) => {
  const next = SQUARE[(index + 1) % SQUARE.length]
  return { x: (x + next.x) / 2, y: (y + next.y) / 2 }
})

describe('clipping a polygon', () => {
  test('fewer than three corners clip nothing', () => {
    expect(clipPolygon(SQUARE, [])).toBe(SQUARE)
    expect(clipPolygon(SQUARE, SQUARE.slice(0, 2))).toBe(SQUARE)
  })

  test('nothing is left outside the clip', () => {
    expect(clipPolygon(rectangle(200, 200, 210, 210), SQUARE)).toBeNull()
    expect(clipPolygon([], SQUARE)).toBeNull()
  })

  test('the clip may go round either way', () => {
    const clip = rectangle(25, 25, 200, 75)
    const cut = { minX: 25, minY: 25, maxX: 100, maxY: 75 }
    const bounds = { minX: 0, minY: 0, maxX: 100, maxY: 100 }
    expect(clipBoundsToPolygon(bounds, clip)).toEqual(cut)
    expect(clipBoundsToPolygon(bounds, clip.toReversed())).toEqual(cut)
  })

  test('a second clip does not bring back a corner the first one cut off', () => {
    const inDiamond = clipPolygon(SQUARE, DIAMOND) ?? []
    const corner = clipPolygon(inDiamond, rectangle(0, 0, 30, 30)) ?? []
    // The diamond's edge x + y = 50 leaves only the far triangle of the small square.
    expect(corner.length).toBeGreaterThanOrEqual(3)
    for (const { x, y } of corner) {
      expect(x + y).toBeGreaterThanOrEqual(50 - 1e-9)
      expect(Math.max(x, y)).toBeLessThanOrEqual(30)
    }
  })

  test('a box that only touches the clip has no area left', () => {
    expect(clipBoundsToPolygon({ minX: 100, minY: 0, maxX: 110, maxY: 10 }, SQUARE)).toBeNull()
  })
})

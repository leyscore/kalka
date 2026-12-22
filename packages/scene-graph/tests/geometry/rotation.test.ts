import { describe, expect, test } from 'bun:test'

import {
  degToRad,
  polygonVertices,
  radToDeg,
  rotatedBBox,
  rotatedCorners,
  rotatePoint
} from '#scene-graph/geometry'

describe('angles', () => {
  test.each([
    [0, 0],
    [90, Math.PI / 2],
    [-180, -Math.PI]
  ])('%p degrees and back', (degrees, radians) => {
    expect(degToRad(degrees)).toBeCloseTo(radians, 12)
    expect(radToDeg(radians)).toBeCloseTo(degrees, 12)
  })
})

describe('turning a box', () => {
  test('a point goes clockwise on screen around the center', () => {
    const turned = rotatePoint(3, 1, 2, 1, Math.PI / 2)
    expect(turned.x).toBeCloseTo(2, 12)
    expect(turned.y).toBeCloseTo(2, 12)
  })

  test('corners start at the top left and go clockwise', () => {
    expect(rotatedCorners(50, 20, 50, 20, 0)).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 40 },
      { x: 0, y: 40 }
    ])
  })

  test('an upright box keeps its exact edges', () => {
    expect(rotatedBBox(10, 20, 30, 40, 0)).toEqual({
      left: 10,
      right: 40,
      top: 20,
      bottom: 60,
      centerX: 25,
      centerY: 40
    })
  })

  test('a quarter turn swaps the sides around the same center', () => {
    const turned = rotatedBBox(0, 0, 200, 100, 90)
    expect(turned.left).toBeCloseTo(50, 9)
    expect(turned.right).toBeCloseTo(150, 9)
    expect(turned.top).toBeCloseTo(-50, 9)
    expect(turned.bottom).toBeCloseTo(150, 9)
    expect(turned.centerX).toBeCloseTo(100, 9)
    expect(turned.centerY).toBeCloseTo(50, 9)
  })

  test('either way round, a half quarter turn widens a square to its diagonal', () => {
    for (const angle of [45, -45]) {
      const { left, right, top, bottom } = rotatedBBox(0, 0, 10, 10, angle)
      expect(right - left).toBeCloseTo(Math.SQRT2 * 10, 9)
      expect(bottom - top).toBeCloseTo(Math.SQRT2 * 10, 9)
    }
  })
})

describe('polygon corners', () => {
  const shape = { width: 100, height: 60, starInnerRadius: 0.5 }

  test('start at the top and never fall below a triangle', () => {
    const corners = polygonVertices({ ...shape, type: 'POLYGON', pointCount: 1 })
    expect(corners).toHaveLength(3)
    expect(corners[0].x).toBeCloseTo(50, 9)
    expect(corners[0].y).toBeCloseTo(0, 9)
  })

  test('a star alternates its points with notches at the inner radius', () => {
    const corners = polygonVertices({ ...shape, type: 'STAR', pointCount: 4 })
    expect(corners).toHaveLength(8)
    // The notch after the top point, an eighth of a turn on and halfway out.
    expect(corners[1].x).toBeCloseTo(50 + 25 * Math.SQRT1_2, 9)
    expect(corners[1].y).toBeCloseTo(30 - 15 * Math.SQRT1_2, 9)
  })
})

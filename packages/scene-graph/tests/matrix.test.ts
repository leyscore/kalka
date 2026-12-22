import { describe, expect, test } from 'bun:test'

import Matrix, { type Mat3 } from '#scene-graph/matrix'
import type { Vector } from '#scene-graph/primitives'

const QUARTER_TURN = Math.PI / 2

function expectClose(actual: Vector | undefined, x: number, y: number) {
  expect(actual?.x).toBeCloseTo(x, 10)
  expect(actual?.y).toBeCloseTo(y, 10)
}

describe('transforms', () => {
  test('move, scale and turn a point', () => {
    const point = { x: 3, y: 4 }
    expect(Matrix.mapPoint(Matrix.identity(), point)).toEqual(point)
    expect(Matrix.mapPoint(Matrix.translated(10, -1), point)).toEqual({ x: 13, y: 3 })
    expect(Matrix.mapPoint(Matrix.scaled(2, 3), point)).toEqual({ x: 6, y: 12 })
    expectClose(Matrix.mapPoint(Matrix.rotated(QUARTER_TURN), point), -4, 3)
  })

  test('scale and turn about a pivot, which stays put', () => {
    const pivot = { x: 50, y: 20 }
    const scaled = Matrix.scaled(2, 3, pivot.x, pivot.y)
    const turned = Matrix.rotated(QUARTER_TURN, pivot.x, pivot.y)
    expectClose(Matrix.mapPoint(scaled, pivot), 50, 20)
    expectClose(Matrix.mapPoint(scaled, { x: 60, y: 30 }), 70, 50)
    expectClose(Matrix.mapPoint(turned, pivot), 50, 20)
    expectClose(Matrix.mapPoint(turned, { x: 60, y: 20 }), 50, 30)
  })

  test('combine so that the last one applies first', () => {
    const move = Matrix.translated(10, 0)
    const double = Matrix.scaled(2, 2)
    expect(Matrix.mapPoint(Matrix.multiply(move, double), { x: 1, y: 1 })).toEqual({ x: 12, y: 2 })
    expect(Matrix.mapPoint(Matrix.multiply(double, move), { x: 1, y: 1 })).toEqual({ x: 22, y: 2 })
    expect(Matrix.multiply()).toEqual(Matrix.identity())
  })

  test('combining a single one copies it', () => {
    const move = Matrix.translated(1, 2)
    const copy = Matrix.multiply(move)
    expect(copy).toEqual(move)
    expect(copy).not.toBe(move)
  })

  test('are undone by their inverse, unless they flatten everything', () => {
    const transform = Matrix.multiply(
      Matrix.translated(30, -12),
      Matrix.rotated(0.7, 5, 9),
      Matrix.scaled(-2, 0.5)
    )
    const inverse = Matrix.invert(transform) ?? []
    expectClose(Matrix.mapPoint(inverse, Matrix.mapPoint(transform, { x: 7, y: 8 })), 7, 8)
    expect(Matrix.invert(Matrix.scaled(1, 0))).toBeNull()
  })

  test('map a run of coordinates, in perspective too', () => {
    expect(Matrix.mapPoints(Matrix.translated(1, 2), [0, 0, 10, 20])).toEqual([1, 2, 11, 22])
    const perspective: Mat3 = [1, 0, 0, 0, 1, 0, 0.5, 0, 1]
    expect(Matrix.mapPoints(perspective, [2, 4])).toEqual([1, 2])
    expect(() => Matrix.mapPoints(Matrix.identity(), [1, 2, 3])).toThrow('a y for every x')
  })
})

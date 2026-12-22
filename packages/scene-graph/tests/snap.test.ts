import { describe, expect, test } from 'bun:test'

import type { Rect } from '#scene-graph/primitives'
import { computeSelectionBounds, computeSnap } from '#scene-graph/snap'

import { createDefaultNode, type SceneNode } from '@kalka/scene-graph'

function layer(id: string, box: Rect, rotation = 0): SceneNode {
  return createDefaultNode(() => id, 'RECTANGLE', { ...box, rotation })
}

function square(x: number, y: number, size: number): Rect {
  return { x, y, width: size, height: size }
}

const NO_ONE = new Set<string>()

describe('snapping a moving box', () => {
  test('goes to the nearest edge of another layer, with a guide along both', () => {
    const target = layer('target', square(100, 200, 50))
    expect(computeSnap(NO_ONE, square(102, 50, 80), [target])).toEqual({
      dx: -2,
      dy: 0,
      guides: [{ axis: 'x', position: 100, from: 50, to: 250 }]
    })
  })

  test('takes the shorter of two moves', () => {
    const layers = [layer('far', square(104, 500, 30)), layer('near', square(99, 900, 30))]
    const { dx, guides } = computeSnap(NO_ONE, square(100, 0, 80), layers)
    expect(dx).toBe(-1)
    expect(guides).toEqual([{ axis: 'x', position: 99, from: 0, to: 930 }])
  })

  test('draws every alignment that is as far, on both axes', () => {
    const { dx, dy, guides } = computeSnap(NO_ONE, square(2, 3, 100), [
      layer('same size', square(0, 0, 100))
    ])
    expect({ dx, dy }).toEqual({ dx: -2, dy: -3 })
    expect(guides.map(({ axis, position }) => [axis, position])).toEqual([
      ['x', 0],
      ['x', 100],
      ['x', 50],
      ['y', 0],
      ['y', 100],
      ['y', 50]
    ])
  })

  test('meets the box around a turned layer', () => {
    const turned = layer('turned', { x: 0, y: 0, width: 100, height: 40 }, 90)
    expect(computeSnap(NO_ONE, square(73, 300, 10), [turned]).dx).toBeCloseTo(-3, 9)
  })

  test('stays put past the threshold, or with nothing but itself around', () => {
    const still = { dx: 0, dy: 0, guides: [] }
    const target = layer('target', square(100, 100, 50))
    expect(computeSnap(NO_ONE, square(0, 0, 10), [target])).toEqual(still)
    expect(computeSnap(NO_ONE, square(105, 500, 10), [target])).toEqual(still)
    expect(computeSnap(NO_ONE, square(105, 500, 10), [target], 6).dx).toBe(-5)
    expect(computeSnap(new Set(['target']), square(101, 101, 50), [target])).toEqual(still)
  })
})

test('the box of a selection covers its layers, turned ones too', () => {
  expect(computeSelectionBounds([])).toBeNull()
  const layers = [
    layer('a', square(0, 0, 50)),
    layer('b', { x: 100, y: 100, width: 60, height: 20 }, 90)
  ]
  const bounds = computeSelectionBounds(layers)
  expect(bounds).toMatchObject({ x: 0, y: 0 })
  expect(bounds?.width).toBeCloseTo(140, 9)
  expect(bounds?.height).toBeCloseTo(140, 9)
})

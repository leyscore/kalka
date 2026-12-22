import { describe, expect, test } from 'bun:test'

import {
  computeAbsoluteBounds,
  computeBounds,
  intersectVisualBounds,
  unionVisualBounds
} from '#scene-graph/geometry'
import type { Vector } from '#scene-graph/primitives'

const LEFT = { minX: 0, minY: 0, maxX: 10, maxY: 10 }

describe('box around rectangles', () => {
  test('covers rectangles that overlap or lie apart', () => {
    const boxes = [
      { x: 5, y: -5, width: 10, height: 10 },
      { x: 100, y: 40, width: 1, height: 2 }
    ]
    expect(computeBounds(boxes)).toEqual({ x: 5, y: -5, width: 96, height: 47 })
  })

  test('is empty at the origin without rectangles', () => {
    expect(computeBounds([])).toEqual({ x: 0, y: 0, width: 0, height: 0 })
  })

  test('takes layers at their canvas position', () => {
    const places: Record<string, Vector> = {
      near: { x: 10, y: 20 },
      far: { x: 50, y: 60 }
    }
    const layers = [
      { id: 'near', width: 30, height: 40 },
      { id: 'far', width: 20, height: 20 }
    ]
    expect(computeAbsoluteBounds(layers, (id) => places[id])).toEqual({
      x: 10,
      y: 20,
      width: 60,
      height: 60
    })
  })
})

describe('two boxes', () => {
  test('join into the box around both, a missing one adding nothing', () => {
    const right = { minX: 20, minY: 5, maxX: 30, maxY: 15 }
    expect(unionVisualBounds(LEFT, right)).toEqual({ minX: 0, minY: 0, maxX: 30, maxY: 15 })
    expect(unionVisualBounds(null, LEFT)).toBe(LEFT)
    expect(unionVisualBounds(LEFT, null)).toBe(LEFT)
    expect(unionVisualBounds(null, null)).toBeNull()
  })

  test('share an area only when they overlap', () => {
    const across = { minX: 5, minY: -5, maxX: 15, maxY: 5 }
    const touching = { minX: 10, minY: 0, maxX: 20, maxY: 10 }
    expect(intersectVisualBounds(LEFT, across)).toEqual({ minX: 5, minY: 0, maxX: 10, maxY: 5 })
    expect(intersectVisualBounds(LEFT, touching)).toBeNull()
  })
})

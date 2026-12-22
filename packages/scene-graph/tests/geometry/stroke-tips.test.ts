import { describe, expect, test } from 'bun:test'

import { nodeVisualBounds, strokeTipBounds, type VisualBoundsNode } from '#scene-graph/geometry'

import { box, stroke } from './layers'

const straight = { x: 0, y: 0 }

function path(...points: Array<[x: number, y: number]>): VisualBoundsNode['vectorNetwork'] {
  return {
    vertices: points.map(([x, y]) => ({ x, y })),
    segments: points.slice(1).map((_, index) => ({
      start: index,
      end: index + 1,
      tangentStart: straight,
      tangentEnd: straight
    })),
    regions: []
  }
}

function vector(overrides: Partial<VisualBoundsNode>): VisualBoundsNode {
  return box('path', { type: 'VECTOR', width: 100, height: 100, ...overrides })
}

describe('the pointed corners and square ends of strokes', () => {
  const corner = path([0, 0], [100, 0], [100, 100])

  test('a right angle reaches half the weight past both of its sides', () => {
    const tips = strokeTipBounds(vector({ vectorNetwork: corner, strokes: [stroke('CENTER', 20)] }))
    expect(tips?.x).toBeCloseTo(110)
    expect(tips?.y).toBeCloseTo(-10)
  })

  test('a star shows its points up to the miter limit, and is cut past it', () => {
    const star = box('star', {
      type: 'STAR',
      width: 110,
      height: 110,
      pointCount: 5,
      starInnerRadius: 0.18,
      strokes: [stroke('CENTER', 10)]
    })
    const top = (strokeMiterLimit: number) =>
      nodeVisualBounds({ ...star, strokeMiterLimit }, () => straight).minY
    expect(top(4)).toBe(-5)
    expect(top(12)).toBeCloseTo(-40.68, 1)
  })

  test('round and beveled corners have no points', () => {
    for (const join of ['ROUND', 'BEVEL'] as const) {
      const strokes = [{ ...stroke('CENTER', 20), join }]
      expect(strokeTipBounds(vector({ vectorNetwork: corner, strokes }))).toBeNull()
    }
  })

  test('the square end of a slanted line reaches past half its weight', () => {
    const strokes = [{ ...stroke('CENTER', 20), cap: 'SQUARE' as const }]
    const tips = strokeTipBounds(vector({ vectorNetwork: path([0, 0], [100, 100]), strokes }))
    const reach = 10 * Math.SQRT2
    expect(tips?.x).toBeCloseTo(-reach)
    expect(tips?.y).toBeCloseTo(-reach)
    expect(tips?.width).toBeCloseTo(100 + 2 * reach)
  })

  test('a stroke inside the edge, a hidden one, or a plain end adds nothing', () => {
    for (const strokes of [[stroke('INSIDE', 20)], [stroke('CENTER', 20, false)]])
      expect(strokeTipBounds(vector({ vectorNetwork: corner, strokes }))).toBeNull()
    const line = path([0, 0], [100, 100])
    const strokes = [stroke('CENTER', 20)]
    expect(strokeTipBounds(vector({ vectorNetwork: line, strokes }))).toBeNull()
  })
})

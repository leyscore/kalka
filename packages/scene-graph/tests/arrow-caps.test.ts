import { describe, expect, test } from 'bun:test'

import {
  arrowCapOverflow,
  arrowLinesSegments,
  collectArrowEndpoints,
  equilateralArrowPoints,
  isArrowCap,
  lineArrowEndpoints,
  lineEndCaps,
  lineEndNetwork,
  openPathEnds
} from '#scene-graph/arrow-caps'
import { strokeOverflow } from '#scene-graph/geometry'
import type { Vector } from '#scene-graph/primitives'
import type { StrokeCap } from '#scene-graph/types'

import { stroke } from './geometry/layers'
import { filled, openPath, segment } from './networks'

const LINE = openPath([0, 0], [100, 0])

function expectClose(actual: Vector, x: number, y: number) {
  expect(actual.x).toBeCloseTo(x, 9)
  expect(actual.y).toBeCloseTo(y, 9)
}

test('two caps draw an arrow', () => {
  const caps: StrokeCap[] = ['NONE', 'ROUND', 'SQUARE', 'ARROW_LINES', 'ARROW_EQUILATERAL']
  expect(caps.filter(isArrowCap)).toEqual(['ARROW_LINES', 'ARROW_EQUILATERAL'])
  expect(isArrowCap(undefined)).toBe(false)
})

describe('arrow heads of a path', () => {
  test('point away from it at its open ends, and nowhere between', () => {
    const corner = openPath([0, 0], [50, 0], [50, 40])
    expect(collectArrowEndpoints(corner, 'ARROW_LINES')).toEqual([
      { x: 0, y: 0, angle: Math.PI, cap: 'ARROW_LINES' },
      { x: 50, y: 40, angle: Math.PI / 2, cap: 'ARROW_LINES' }
    ])
    expect(collectArrowEndpoints(filled(corner), 'ARROW_LINES')).toEqual([])
    expect(collectArrowEndpoints(corner, 'ROUND')).toEqual([])
  })

  test('follow the handle of a curve', () => {
    const arch = { ...LINE, segments: [segment(0, 1, { x: 0, y: 20 }, { x: 0, y: 20 })] }
    const angles = collectArrowEndpoints(arch, 'ARROW_LINES').map(({ angle }) => angle)
    expect(angles).toEqual([-Math.PI / 2, -Math.PI / 2])
  })

  test('take the cap of their own point first', () => {
    const round = openPath([0, 0, 'ROUND'], [100, 0])
    expect(collectArrowEndpoints(round, 'ARROW_LINES').map(({ x }) => x)).toEqual([100])
    const arrow = openPath([0, 0, 'ARROW_EQUILATERAL'], [100, 0])
    expect(collectArrowEndpoints(arrow, 'NONE')).toMatchObject([{ x: 0, cap: 'ARROW_EQUILATERAL' }])
  })

  test('are left out when both ends are the same place', () => {
    expect(collectArrowEndpoints(openPath([5, 5], [5, 5]), 'ARROW_LINES')).toEqual([])
  })
})

describe('shape of an arrow head', () => {
  const LENGTH = 2 * Math.sqrt(3)

  test('a filled one has equal sides, four times the stroke, behind its tip', () => {
    const [tip, left, right] = equilateralArrowPoints({ x: 10, y: 5, angle: 0 }, 1)
    expect(tip).toEqual({ x: 10, y: 5 })
    expectClose(left, 10 - LENGTH, 3)
    expectClose(right, 10 - LENGTH, 7)
    const [, thickLeft] = equilateralArrowPoints({ x: 0, y: 0, angle: Math.PI / 2 }, 3)
    expectClose(thickLeft, 6, -3 * LENGTH)
  })

  test('an open one has its two sides, from the tip', () => {
    const [left, right] = arrowLinesSegments({ x: 10, y: 5, angle: 0 }, 1)
    expect([left.from, right.from]).toEqual([
      { x: 10, y: 5 },
      { x: 10, y: 5 }
    ])
    const ends = [left.to, right.to].toSorted((a, b) => a.y - b.y)
    expectClose(ends[0], 10 - LENGTH, 3)
    expectClose(ends[1], 10 - LENGTH, 7)
  })
})

describe('ends of a line', () => {
  test('take its cap, unless its network says otherwise', () => {
    expect(lineEndCaps('ARROW_LINES')).toEqual({ start: 'ARROW_LINES', end: 'ARROW_LINES' })
    const network = lineEndNetwork(100, 0, { end: 'ARROW_EQUILATERAL' })
    expect(network).toEqual(openPath([0, 0], [100, 0, 'ARROW_EQUILATERAL']))
    expect(lineEndCaps('NONE', network)).toEqual({ start: 'NONE', end: 'ARROW_EQUILATERAL' })
    expect(lineArrowEndpoints(100, 0, 'NONE', network)).toEqual([
      { x: 100, y: 0, angle: 0, cap: 'ARROW_EQUILATERAL' }
    ])
  })

  test('point along it, both ways', () => {
    const [start, end] = lineArrowEndpoints(30, 40, 'ARROW_LINES')
    expect(start).toMatchObject({ x: 0, y: 0, angle: Math.atan2(-40, -30) })
    expect(end).toMatchObject({ x: 30, y: 40, angle: Math.atan2(40, 30) })
    expect(lineArrowEndpoints(0, 0, 'ARROW_LINES')).toEqual([])
    expect(lineArrowEndpoints(30, 40, 'ROUND')).toEqual([])
  })

  test('are two for one open run, and none for a loop or a fork', () => {
    const run = {
      ...openPath([0, 0], [10, 10], [20, 0], [10, 30]),
      segments: [segment(1, 0), segment(1, 2)]
    }
    expect(openPathEnds(run)).toEqual([0, 2])
    expect(openPathEnds({ ...run, segments: [...run.segments, segment(2, 0)] })).toBeNull()
    expect(openPathEnds({ ...run, segments: [...run.segments, segment(1, 3)] })).toBeNull()
  })
})

describe('room for an arrow head', () => {
  test('is its side and half its stroke, for the widest one drawn', () => {
    const strokes = [stroke('CENTER', 2), stroke('CENTER', 4), stroke('CENTER', 50, false)]
    expect(arrowCapOverflow(strokes, 'ARROW_LINES')).toBe(18)
    expect(strokeOverflow(strokes, 'ARROW_LINES')).toBe(18)
    expect(arrowCapOverflow(strokes, 'NONE')).toBe(0)
    expect(arrowCapOverflow()).toBe(0)
  })

  test('goes by the stroke’s own cap, then the layer’s, or by any point’s', () => {
    const thin = stroke('CENTER', 2)
    expect(arrowCapOverflow([{ ...thin, cap: 'ARROW_LINES' }], 'NONE')).toBe(9)
    expect(arrowCapOverflow([{ ...thin, cap: 'ROUND' }], 'ARROW_LINES')).toBe(0)
    const network = lineEndNetwork(100, 0, { start: 'ARROW_LINES' })
    expect(arrowCapOverflow([thin], 'NONE', network)).toBe(9)
    expect(strokeOverflow([thin], 'NONE', network)).toBe(9)
  })
})

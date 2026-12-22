import { describe, expect, test } from 'bun:test'

import { breakAtVertex, deleteVertex, removeVertex, splitSegmentAt } from '#core/vector/points'
import { computeAccurateBounds, nearestPointOnNetwork } from '#core/vector/segment'

import { curve, line, network, square } from './networks'

const ARCH = network(
  [
    [0, 0],
    [100, 0]
  ],
  [curve(0, 1, [0, 40], [0, 40])]
)

describe('adding a point on a segment', () => {
  test('cuts a line in two, in the order its loop runs', () => {
    const { network: cut, newVertexIndex } = splitSegmentAt(square(), { segmentIndex: 1, t: 0.3 })
    expect(newVertexIndex).toBe(4)
    expect(cut.vertices[4]).toEqual({ x: 10, y: 3, handleMirroring: 'NONE' })
    expect(cut.segments[1]).toEqual(line(1, 4))
    expect(cut.segments[4]).toEqual(line(4, 2))
    expect(cut.regions[0].loops).toEqual([[0, 1, 4, 2, 3]])
  })

  test('a loop that runs along the segment backwards meets its parts the other way round', () => {
    const backwards = { ...square(), regions: [{ ...square().regions[0], loops: [[3, 2, 1, 0]] }] }
    const { network: cut } = splitSegmentAt(backwards, { segmentIndex: 1, t: 0.3 })
    expect(cut.regions[0].loops).toEqual([[3, 2, 4, 1, 0]])
  })

  test('keeps the shape of a curve and makes the point smooth', () => {
    const { network: cut, newVertexIndex } = splitSegmentAt(ARCH, { segmentIndex: 0, t: 0.4 })
    expect(cut.vertices[newVertexIndex].handleMirroring).toBe('ANGLE_AND_LENGTH')
    expect(computeAccurateBounds(cut).height).toBeCloseTo(30, 9)
    for (const [index] of cut.segments.entries()) {
      const middle = splitSegmentAt(cut, { segmentIndex: index, t: 0.5 })
      const { x, y } = middle.network.vertices[middle.newVertexIndex]
      expect(nearestPointOnNetwork({ x, y }, ARCH, 1)?.distance).toBeLessThan(0.05)
    }
  })
})

describe('taking a point out', () => {
  test('gives back the curve it was added to', () => {
    const { network: cut, newVertexIndex } = splitSegmentAt(ARCH, { segmentIndex: 0, t: 0.5 })
    const healed = removeVertex(cut, newVertexIndex)
    expect(healed?.vertices).toEqual(ARCH.vertices)
    expect(healed?.segments).toHaveLength(1)
    const [{ tangentStart, tangentEnd }] = healed?.segments ?? []
    expect(tangentStart.y).toBeCloseTo(40, 9)
    expect(tangentEnd.y).toBeCloseTo(40, 9)
  })

  test('joins its two segments, renumbers the points after it and keeps the fill', () => {
    const healed = removeVertex(square(), 1)
    expect(healed?.vertices).toHaveLength(3)
    expect(healed?.segments.map(({ start, end }) => [start, end])).toEqual([
      [0, 1],
      [1, 2],
      [2, 0]
    ])
    expect(healed?.regions[0].loops).toEqual([[0, 1, 2]])
  })

  test('the joining curve goes through a sharp corner that it replaces', () => {
    const corner = network(
      [
        [0, 0],
        [10, 10],
        [20, 0]
      ],
      [line(0, 1), line(1, 2)]
    )
    const healed = removeVertex(corner, 1)
    expect(healed && nearestPointOnNetwork({ x: 10, y: 10 }, healed, 1)?.distance).toBeLessThan(
      0.01
    )
  })

  test('at a crossing, the segments that met there go with it', () => {
    const star = network(
      [
        [0, 0],
        [10, 0],
        [0, 10],
        [-10, 0]
      ],
      [line(0, 1), line(0, 2), line(0, 3), line(2, 3)]
    )
    expect(removeVertex(star, 0)?.segments).toEqual([line(1, 2)])
  })

  test('the last point stays', () => {
    expect(removeVertex(network([[0, 0]], []), 0)).toBeNull()
    expect(deleteVertex(network([[0, 0]], []), 0)).toBeNull()
  })
})

test('deleting a point opens the path and unfills it', () => {
  const opened = deleteVertex(square(), 0)
  expect(opened?.vertices).toHaveLength(3)
  expect(opened?.segments).toEqual([line(0, 1), line(1, 2)])
  expect(opened?.regions).toEqual([])
})

describe('cutting the path at a point', () => {
  test('each side gets its own sharp point', () => {
    const smooth = network(
      [
        [0, 0],
        [10, 0],
        [20, 0]
      ],
      [curve(0, 1, [1, 1], [-2, 2]), curve(1, 2, [2, -2], [-1, 1])]
    )
    const cut = breakAtVertex(smooth, 1)
    expect(cut.vertices[3]).toEqual({ x: 10, y: 0 })
    expect(cut.segments).toEqual([curve(0, 1, [1, 1], [0, 0]), curve(3, 2, [0, 0], [-1, 1])])
  })

  test('opens a filled loop', () => {
    const cut = breakAtVertex(square(), 0)
    expect(cut.segments[0].start).toBe(4)
    expect(cut.segments[3].end).toBe(0)
    expect(cut.regions).toEqual([])
  })

  test('an end of the path has nothing to cut', () => {
    expect(breakAtVertex(ARCH, 0)).toBe(ARCH)
    expect(breakAtVertex(ARCH, 1)).toBe(ARCH)
  })
})

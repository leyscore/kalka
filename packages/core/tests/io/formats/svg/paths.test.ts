import { describe, expect, test } from 'bun:test'

import type { VectorNetwork, VectorSegment } from '@kalka/scene-graph'

import { geometryBlobToSVGPath, vectorNetworkToSVGPaths } from '#core/io/formats/svg/paths'

const CLOSE = 0
const MOVE = 1
const LINE = 2
const QUADRATIC = 3
const CUBIC = 4

/** Commands as saved geometry holds them: a byte, then its numbers as 32-bit floats. */
function blob(...commands: Array<[command: number, ...numbers: number[]]>): Uint8Array {
  return Buffer.concat(
    commands.map(([command, ...numbers]) =>
      Buffer.concat([Buffer.of(command), Buffer.from(Float32Array.from(numbers).buffer)])
    )
  )
}

describe('saved geometry as path data', () => {
  test('has a letter per command, with its points', () => {
    expect(geometryBlobToSVGPath(blob())).toBe('')
    expect(
      geometryBlobToSVGPath(
        blob(
          [MOVE, 10, 20],
          [LINE, 30, 40],
          [QUADRATIC, 1, 2, 3, 4],
          [CUBIC, 1, 2, 3, 4, 5, 6],
          [CLOSE]
        )
      )
    ).toBe('M10 20L30 40Q1 2 3 4C1 2 3 4 5 6Z')
  })

  test('keeps two decimals, or all of them', () => {
    const point = blob([MOVE, 0.125, -7.0625])
    expect(geometryBlobToSVGPath(point)).toBe('M0.13 -7.06')
    expect(geometryBlobToSVGPath(point, null)).toBe('M0.125 -7.0625')
  })

  test('leaves out a close before the first point and stops at what it does not know', () => {
    expect(geometryBlobToSVGPath(blob([CLOSE], [MOVE, 1, 2], [LINE, 3, 4]))).toBe('M1 2L3 4')
    expect(geometryBlobToSVGPath(blob([MOVE, 1, 2], [9], [LINE, 3, 4]))).toBe('M1 2')
  })
})

/** Points by `x,y`, joined by segments between their indexes, bent when given tangents. */
function network(
  points: Array<[x: number, y: number]>,
  joins: Array<[start: number, end: number, tangents?: Partial<VectorSegment>]>,
  loops?: number[][]
): VectorNetwork {
  const straight = { x: 0, y: 0 }
  return {
    vertices: points.map(([x, y]) => ({ x, y })),
    segments: joins.map(([start, end, tangents]) => ({
      start,
      end,
      tangentStart: straight,
      tangentEnd: straight,
      ...tangents
    })),
    regions: loops ? [{ windingRule: 'NONZERO', loops }] : []
  }
}

describe('a vector network as path data', () => {
  const row = [0, 10, 20, 30].map((x): [number, number] => [x, 0])
  const triangle: Array<[number, number]> = [
    [0, 0],
    [100, 0],
    [50, 100]
  ]

  test('nothing makes no path', () => {
    expect(vectorNetworkToSVGPaths(network([], []))).toEqual([])
  })

  test('a segment is a line, or a curve by its tangents', () => {
    const ends: Array<[number, number]> = [
      [0, 0],
      [100, 0]
    ]
    expect(vectorNetworkToSVGPaths(network(ends, [[0, 1]]))).toEqual(['M0 0L100 0'])
    const bend = { tangentStart: { x: 5, y: 50 }, tangentEnd: { x: -5, y: 40 } }
    expect(vectorNetworkToSVGPaths(network(ends, [[0, 1, bend]]))).toEqual([
      'M0 0C5 50 95 40 100 0'
    ])
  })

  test('segments that join are drawn in one stroke, in whatever order they were made', () => {
    const joins: Array<[number, number]> = [
      [1, 2],
      [0, 1],
      [2, 3]
    ]
    expect(vectorNetworkToSVGPaths(network(row, joins))).toEqual(['M0 0L10 0L20 0L30 0'])
  })

  test('segments that come back to where they started are closed', () => {
    const [path, ...rest] = vectorNetworkToSVGPaths(
      network(triangle, [
        [0, 1],
        [1, 2],
        [2, 0]
      ])
    )
    expect(rest).toEqual([])
    expect(path).toBe('M100 0L50 100L0 0L100 0Z')
  })

  test('a region follows its loop, turning segments drawn the other way', () => {
    const turned = network(
      triangle,
      [
        [1, 0],
        [1, 2],
        [0, 2]
      ],
      [[0, 1, 2]]
    )
    expect(vectorNetworkToSVGPaths(turned)).toEqual(['M0 0L100 0L50 100L0 0Z'])
  })

  test('a curve drawn from its end swaps its tangents', () => {
    const bend = { tangentStart: { x: 0, y: -30 }, tangentEnd: { x: 0, y: -10 } }
    const loop = network(
      triangle,
      [
        [0, 1],
        [2, 1, bend],
        [2, 0]
      ],
      [[0, 1, 2]]
    )
    const [path] = vectorNetworkToSVGPaths(loop)
    expect(path).toStartWith('M0 0L100 0C')
    expect(path).toEndWith(' 50 100L0 0Z')
  })

  test('a gap in a loop starts again without closing', () => {
    const gap = network(
      row,
      [
        [0, 1],
        [2, 3]
      ],
      [[0, 1]]
    )
    expect(vectorNetworkToSVGPaths(gap)).toEqual(['M0 0L10 0M20 0L30 0'])
  })
})

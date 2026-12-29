import { describe, expect, test } from 'bun:test'

import { isEqual } from 'es-toolkit'

import type { GeometryPath, VectorNetwork, VectorSegment } from '@kalka/scene-graph'

import { geometryBlobToSVGPath } from '#core/io/formats/svg/paths'
import { strokeParts } from '#core/vector/closed-parts'
import { regionFillGeometry } from '#core/vector/fill-geometry'

import {
  arrangements,
  curve,
  leaves,
  line,
  network,
  outline,
  square,
  squareWithTail
} from './networks'

const SQUARE = 'M0 0L10 0L10 10L0 10L0 0Z'

/** The closed and the open part as path data, with the rule of each closed outline. */
function parts(vectorNetwork: VectorNetwork | null, fillGeometry: GeometryPath[] = []) {
  const { closed, open } = strokeParts({ vectorNetwork, fillGeometry })
  const drawn = ({ commandsBlob }: GeometryPath) => geometryBlobToSVGPath(commandsBlob)
  return {
    closed: closed.map(drawn),
    rules: closed.map(({ windingRule }) => windingRule),
    open: open.map(drawn)
  }
}

/** Path commands as a file saves them: the code of each, then its coordinates. */
function saved(...commands: [code: number, ...coordinates: number[]][]): GeometryPath {
  const bytes = commands.flatMap(([code, ...coordinates]) => [
    code,
    ...new Uint8Array(new Float32Array(coordinates).buffer)
  ])
  return { windingRule: 'EVENODD', commandsBlob: Uint8Array.from(bytes) }
}

describe('the parts of a path', () => {
  test('a region is closed, and so is a path that comes back to its start without one', () => {
    expect(parts(square())).toMatchObject({ closed: [SQUARE], open: [] })
    expect(parts({ ...square(), regions: [] })).toMatchObject({
      closed: ['M10 0L10 10L0 10L0 0L10 0Z'],
      open: []
    })
  })

  test('a path that stops elsewhere is open', () => {
    const corner = network(
      [
        [0, 0],
        [10, 0],
        [10, 10]
      ],
      [line(0, 1), line(1, 2)]
    )
    expect(parts(corner)).toMatchObject({ closed: [], open: ['M0 0L10 0L10 10'] })
  })

  test('segments beside a region are sorted by whether they close', () => {
    const mixed = square()
    const triangle = [
      { x: 20, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 10 }
    ]
    mixed.vertices.push(...triangle, { x: 40, y: 0 }, { x: 50, y: 0 })
    mixed.segments.push(line(7, 8), line(4, 5), line(5, 6), line(6, 4))
    expect(parts(mixed)).toMatchObject({
      closed: [SQUARE, 'M30 0L30 10L20 0L30 0Z'],
      open: ['M40 0L50 0']
    })
  })

  test('a saved outline stands for the regions, with its rule', () => {
    const rounded = saved([1, 2, 0], [2, 10, 0], [2, 10, 10], [0])
    expect(parts(square(), [rounded])).toEqual({
      closed: ['M2 0L10 0L10 10Z'],
      rules: ['EVENODD'],
      open: []
    })
    // Without regions, the path is what is stroked, and the outline still says what is filled.
    expect(parts(outline(square().vertices), [rounded]).rules).toEqual(['EVENODD'])
  })

  test('a saved outline that stands for the regions is closed, with or without a command for it', () => {
    const [start, right, below, left] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10]
    ]
    const sides = [right, below, left].map(([x, y]): [number, number, number] => [2, x, y])
    const back = saved([1, ...start], ...sides, [2, ...start])
    const short = saved([1, ...start], ...sides)
    expect(parts(square(), [back])).toMatchObject({ closed: [SQUARE], open: [] })
    expect(parts(square(), [short]).closed).toEqual(['M0 0L10 0L10 10L0 10Z'])
    // A move that nothing follows draws nothing, and an empty outline stands for nothing.
    expect(parts(square(), [saved([1, ...start], ...sides, [0], [1, 5, 5])]).closed).toEqual([
      'M0 0L10 0L10 10L0 10Z'
    ])
    expect(parts(square(), [saved()]).closed).toEqual([SQUARE])
  })

  test('a long saved outline is closed as a short one is', () => {
    const back = Array.from({ length: 100_000 }, (_, step): [number, number, number] => [
      2,
      step + 1,
      step % 7
    ])
    const long = saved([1, 0, 0], ...back, [2, 0, 0])
    for (const path of [square(), null]) {
      const { closed, open } = strokeParts({ vectorNetwork: path, fillGeometry: [long] })
      expect(open).toEqual([])
      expect(closed.map(({ commandsBlob }) => commandsBlob.length)).toEqual([
        long.commandsBlob.length + 1
      ])
    }
  })

  test('a region whose loop passes a point twice keeps both of its curves', () => {
    const natural = leaves()
    natural.segments = [
      curve(1, 0, [10, -20], [-10, -20]),
      curve(0, 1, [-10, 20], [10, 20]),
      curve(0, 2, [10, -20], [-10, -20]),
      curve(2, 0, [-10, 20], [10, 20])
    ]
    // The first two join the same points, so only the third tells which way the loop starts.
    for (const loop of [
      [0, 1, 2, 3],
      [1, 0, 2, 3]
    ]) {
      const drawn = parts({ ...natural, regions: [{ windingRule: 'NONZERO', loops: [loop] }] })
      const named = natural.segments.map((segment) => segmentName(natural, segment))
      expect(drawn.closed.flatMap(edgesOf).flat().toSorted()).toEqual(named.toSorted())
    }
  })

  test('a saved outline without a path is closed where it comes back to its start', () => {
    const mixed = saved(
      [1, 0, 0],
      [2, 10, 0],
      [2, 10, 10],
      [0],
      [1, 20, 0],
      [2, 30, 0],
      [1, 40, 0],
      [2, 50, 0],
      [2, 50, 10],
      [2, 40, 0]
    )
    expect(parts(null, [mixed])).toMatchObject({
      closed: ['M0 0L10 0L10 10ZM40 0L50 0L50 10L40 0Z'],
      open: ['M20 0L30 0']
    })
    expect(parts(null, regionFillGeometry(square())).closed).toEqual([SQUARE])
  })

  test('nothing has no parts', () => {
    expect(parts(null)).toEqual({ closed: [], rules: [], open: [] })
    expect(parts(network([], []))).toEqual({ closed: [], rules: [], open: [] })
  })
})

type Points = number[][]

/** A line or curve by its points, the same from either end. */
function edgeName(points: Points): string {
  return [points, points.toReversed()].map((way) => way.join(' ')).toSorted()[0]
}

function segmentName({ vertices }: VectorNetwork, segment: VectorSegment): string {
  const { start, end, tangentStart, tangentEnd } = segment
  const [from, to] = [vertices[start], vertices[end]]
  const isStraight = [tangentStart, tangentEnd].every(({ x, y }) => x === 0 && y === 0)
  const controls = [
    [from.x + tangentStart.x, from.y + tangentStart.y],
    [to.x + tangentEnd.x, to.y + tangentEnd.y]
  ]
  return edgeName([[from.x, from.y], ...(isStraight ? [] : controls), [to.x, to.y]])
}

/** The edges of every subpath, in an order that does not depend on how it was drawn. */
function edgesOf(data: string): string[][] {
  const subpaths: string[][] = []
  let first: number[] = []
  let pen: number[] = []
  for (const [, command, numbers] of data.matchAll(/([MLCZ])([^MLCZ]*)/g)) {
    const values = (numbers.match(/[^ ,]+/g) ?? []).map(Number)
    const points = command === 'Z' ? [first] : []
    for (let at = 0; at < values.length; at += 2) points.push(values.slice(at, at + 2))
    const to = points.at(-1) ?? first
    if (command === 'M') {
      first = to
      subpaths.push([])
    } else if (command !== 'Z' || !isEqual(to, pen)) {
      subpaths.at(-1)?.push(edgeName([pen, ...points]))
    }
    pen = to
  }
  return subpaths.map((edges) => edges.toSorted()).toSorted()
}

/** Every arrangement of a path is parted into the same loops and the same open segments. */
function expectParts(path: VectorNetwork, loops: number[][], open: number[]) {
  const named = (indexes: number[]) =>
    indexes.map((index) => segmentName(path, path.segments[index])).toSorted()
  const expected = JSON.stringify([loops.map(named).toSorted(), named(open)])
  const wrong = arrangements(path).filter((arranged) => {
    const drawn = parts(arranged)
    const found = [
      drawn.closed.flatMap(edgesOf).toSorted(),
      drawn.open.flatMap(edgesOf).flat().toSorted()
    ]
    return JSON.stringify(found) !== expected
  })
  expect(wrong).toHaveLength(0)
}

describe('however the segments are ordered and directed', () => {
  test.each([0, 1, 2, 3])('a square with a tail at corner %i is a square and a tail', (corner) => {
    expectParts(squareWithTail(corner), [[0, 1, 2, 3]], [4])
  })

  test('two curves that share a point are each a loop', () => {
    expectParts(
      leaves(),
      [
        [0, 1],
        [2, 3]
      ],
      []
    )
  })

  test('a leaf and a triangle that share a point are each a loop', () => {
    const both = leaves()
    both.vertices.push({ x: 80, y: 60 })
    both.segments.splice(2, 2, line(0, 2), line(2, 3), line(3, 0))
    expectParts(
      both,
      [
        [0, 1],
        [2, 3, 4]
      ],
      []
    )
  })

  test('a curve from a point to itself is a loop, with a tail or without', () => {
    const drop = network(
      [
        [0, 0],
        [0, 30]
      ],
      [curve(0, 0, [-20, -20], [20, -20]), line(0, 1)]
    )
    expectParts(drop, [[0]], [1])
  })

  test('two loops joined by a segment are closed and the segment is not', () => {
    const joined = network(
      [
        [0, 0],
        [10, 0],
        [30, 0],
        [40, 0],
        [40, 10]
      ],
      [
        curve(0, 1, [0, 9], [0, 9]),
        curve(0, 1, [0, -9], [0, -9]),
        line(1, 2),
        line(2, 3),
        line(3, 4),
        line(4, 2)
      ]
    )
    expectParts(
      joined,
      [
        [0, 1],
        [3, 4, 5]
      ],
      [2]
    )
  })

  test('loops that no round trip can cover stay open, with every segment drawn', () => {
    const { vertices, segments } = square()
    expectParts({ vertices, segments: [...segments, line(0, 2)], regions: [] }, [], [0, 1, 2, 3, 4])
    const leaf = [curve(0, 1, [0, 5], [0, 5]), curve(1, 0, [0, -5], [0, -5])]
    const divided = network(
      [
        [0, 0],
        [10, 0],
        [5, 9]
      ],
      [...leaf, line(0, 2), line(2, 1)]
    )
    expectParts(divided, [], [0, 1, 2, 3])
  })
})

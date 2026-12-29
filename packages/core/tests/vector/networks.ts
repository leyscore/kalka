import { permutations } from '#core-tests/helpers/permutations'

import type { VectorNetwork, VectorSegment } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

type Point = [x: number, y: number]

export function line(start: number, end: number): VectorSegment {
  return { start, end, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
}

export function curve(
  start: number,
  end: number,
  [startX, startY]: Point,
  [endX, endY]: Point
): VectorSegment {
  const tangentStart = { x: startX, y: startY }
  return { start, end, tangentStart, tangentEnd: { x: endX, y: endY } }
}

export function network(
  points: Point[],
  segments: VectorSegment[],
  ...loops: number[][]
): VectorNetwork {
  return {
    vertices: points.map(([x, y]) => ({ x, y })),
    segments,
    regions: loops.map((loop) => ({ windingRule: 'NONZERO', loops: [loop] }))
  }
}

/** A closed outline of straight segments through the points. */
export function outline(points: Vector[]): VectorNetwork {
  const segments = points.map((_, index) => line(index, (index + 1) % points.length))
  return { vertices: points, segments, regions: [] }
}

/** A filled 10 by 10 square, its sides numbered from the top one clockwise. */
export function square(): VectorNetwork {
  return network(
    [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10]
    ],
    [line(0, 1), line(1, 2), line(2, 3), line(3, 0)],
    [0, 1, 2, 3]
  )
}

/** The same segment, named from its other end. */
function reversed({ start, end, tangentStart, tangentEnd }: VectorSegment): VectorSegment {
  return { start: end, end: start, tangentStart: tangentEnd, tangentEnd: tangentStart }
}

/** The same path with its segments in every order, each in both directions. */
export function arrangements({ vertices, segments }: VectorNetwork): VectorNetwork[] {
  const directions = Array.from({ length: 2 ** segments.length }, (_, turned) =>
    segments.map((segment, index) => ((turned >> index) & 1 ? reversed(segment) : segment))
  )
  return directions.flatMap((turned) =>
    permutations(turned).map((order) => ({ vertices, segments: order, regions: [] }))
  )
}

/** Two leaves that share the point at 40,20, each of two curves: 0..40 and 40..80 across. */
export function leaves(): VectorNetwork {
  return network(
    [
      [40, 20],
      [0, 20],
      [80, 20]
    ],
    [
      curve(0, 1, [-10, -20], [10, -20]),
      curve(1, 0, [10, 20], [-10, 20]),
      curve(0, 2, [10, -20], [-10, -20]),
      curve(2, 0, [-10, 20], [10, 20])
    ]
  )
}

/** A 40 by 40 square with a line from one of its corners to a point outside it. */
export function squareWithTail(corner: number, to: Point = [60, -20]): VectorNetwork {
  return network(
    [[0, 0], [40, 0], [40, 40], [0, 40], to],
    [line(0, 1), line(1, 2), line(2, 3), line(3, 0), line(corner, 4)]
  )
}

/**
 * A 40 by 40 square in the middle of an 80 by 80 one, without regions, and with tails that come
 * first or last; `isHole` when the squares go round in opposite ways.
 */
export function nestedLoops() {
  const points: Point[] = [
    [0, 0],
    [80, 0],
    [80, 80],
    [0, 80],
    [20, 20],
    [60, 20],
    [60, 60],
    [20, 60],
    [-30, 40]
  ]
  const outer = [line(0, 1), line(1, 2), line(2, 3), line(3, 0)]
  const clockwise = [line(4, 5), line(5, 6), line(6, 7), line(7, 4)]
  const counterclockwise = [line(4, 7), line(7, 6), line(6, 5), line(5, 4)]
  const tail = line(8, 1)
  // Walked from its tail, the outer square goes counterclockwise.
  return [
    { segments: [tail, ...outer, ...clockwise], isHole: true },
    { segments: [tail, ...outer, ...counterclockwise], isHole: false },
    { segments: [...outer, ...clockwise, tail], isHole: false },
    { segments: [...outer, ...counterclockwise, tail], isHole: true },
    { segments: [...outer, ...counterclockwise], isHole: true }
  ].map(({ segments, isHole }) => ({ vectorNetwork: network(points, segments), isHole }))
}

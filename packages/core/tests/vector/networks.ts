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

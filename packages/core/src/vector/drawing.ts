import type { VectorNetwork } from '@kalka/scene-graph'

import { segmentsAtVertices } from './parts'
import { isLineSegment } from './segment'

/** Where a path is drawn: a CanvasKit path builder, or the commands of a stored outline. */
export interface PathSink {
  moveTo(x: number, y: number): unknown
  lineTo(x: number, y: number): unknown
  cubicTo(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): unknown
  close(): unknown
}

type Shape = Pick<VectorNetwork, 'vertices' | 'segments'>

/** Draws segments one after the other from a point, each from the end the last one reached. */
function drawRun(
  sink: PathSink,
  { vertices, segments }: Shape,
  run: readonly number[],
  start: number
): void {
  sink.moveTo(vertices[start].x, vertices[start].y)
  let at = start
  for (const index of run) {
    const segment = segments[index]
    const forward = segment.start === at
    const [from, to] = forward ? [segment.start, segment.end] : [segment.end, segment.start]
    const [leaving, arriving] = forward
      ? [segment.tangentStart, segment.tangentEnd]
      : [segment.tangentEnd, segment.tangentStart]
    const { x, y } = vertices[to]
    if (isLineSegment(segment)) sink.lineTo(x, y)
    else {
      const origin = vertices[from]
      sink.cubicTo(origin.x + leaving.x, origin.y + leaving.y, x + arriving.x, y + arriving.y, x, y)
    }
    at = to
  }
}

/** Whether two segments of a run meet at this point of the first one. */
function meetsAt({ segments }: Shape, vertex: number, second: number | undefined): boolean {
  if (second === undefined) return false
  const { start, end } = segments[second]
  return vertex === start || vertex === end
}

/** Draws a region's loop as a closed outline. */
export function drawLoop(sink: PathSink, shape: Shape, loop: readonly number[]): void {
  if (loop.length === 0) return
  const { start, end } = shape.segments[loop[0]]
  const forward = loop.length === 1 || meetsAt(shape, end, loop[1])
  drawRun(sink, shape, loop, forward ? start : end)
  sink.close()
}

/**
 * Runs of segments from each loose end of the path, as far as each goes. A path without loose
 * ends gives one run, from its first point.
 */
function openRuns({ segments }: Shape): number[][] {
  if (segments.length === 0) return []
  const around = segmentsAtVertices(segments)
  const looseEnds = [...around].filter(([, at]) => at.length === 1).map(([vertex]) => vertex)
  const drawn = new Set<number>()
  const nextFrom = (vertex: number) => around.get(vertex)?.find((index) => !drawn.has(index))

  return (looseEnds.length > 0 ? looseEnds : [segments[0].start]).map((first) => {
    const run: number[] = []
    let vertex = first
    for (let index = nextFrom(vertex); index !== undefined; index = nextFrom(vertex)) {
      drawn.add(index)
      run.push(index)
      const { start, end } = segments[index]
      vertex = start === vertex ? end : start
    }
    return run
  })
}

/** Draws every segment without closing or filling: runs from the loose ends, then what is left. */
export function drawOpenPaths(sink: PathSink, shape: Shape): void {
  const left = new Set(shape.segments.keys())
  for (const run of openRuns(shape)) {
    if (run.length === 0) continue
    const { start, end } = shape.segments[run[0]]
    drawRun(sink, shape, run, meetsAt(shape, start, run[1]) ? end : start)
    for (const index of run) left.delete(index)
  }
  for (const index of left) drawRun(sink, shape, [index], shape.segments[index].start)
}

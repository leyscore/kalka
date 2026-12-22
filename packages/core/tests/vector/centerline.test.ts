import { describe, expect, test } from 'bun:test'

import type { VectorNetwork } from '@kalka/scene-graph'
import { degToRad } from '@kalka/scene-graph/geometry'
import type { Vector } from '@kalka/scene-graph/primitives'

import {
  fitCircleArc,
  isClosedThinCrescent,
  vectorNetworkToCenterlinePath
} from '#core/vector/centerline'

import { line, outline, square } from './networks'
import { drawnPath, recordingCanvasKit as ck } from './skia-double'

function onCircle(radius: number, degrees: number): Vector {
  const radians = degToRad(degrees)
  return { x: radius * Math.cos(radians), y: radius * Math.sin(radians) }
}

/** A half ring around the origin: out along its outer edge and back along its inner one. */
function halfRing(inner: number, outer: number, steps: number): VectorNetwork {
  const angles = Array.from({ length: steps + 1 }, (_, step) => (180 * step) / steps)
  return outline([
    ...angles.map((angle) => onCircle(outer, angle)),
    ...angles.toReversed().map((angle) => onCircle(inner, angle))
  ])
}

function centerline(path: VectorNetwork): string[] {
  return drawnPath(vectorNetworkToCenterlinePath(ck, path)).commands
}

describe('arc through points', () => {
  test('goes the way round that they do', () => {
    const angles = [0, 60, 120, 270]
    const clockwise = fitCircleArc(angles.map((angle) => onCircle(100, angle)))
    expect(clockwise?.r).toBeCloseTo(100, 9)
    expect(clockwise?.cx).toBeCloseTo(0, 9)
    expect(clockwise?.sweepDeg).toBeCloseTo(270, 9)
    const back = fitCircleArc(angles.toReversed().map((angle) => onCircle(100, angle)))
    expect(back?.startAngleDeg).toBeCloseTo(-90, 9)
    expect(back?.sweepDeg).toBeCloseTo(-270, 9)
  })

  test('needs three points that are not in line, all on one circle', () => {
    const inLine = [0, 5, 10].map((x) => ({ x, y: 0 }))
    expect(fitCircleArc(inLine.slice(0, 2))).toBeNull()
    expect(fitCircleArc(inLine)).toBeNull()
    const astray = [...[0, 45, 90, 135].map((angle) => onCircle(100, angle)), { x: 0, y: 0 }]
    expect(fitCircleArc(astray)).toBeNull()
  })
})

describe('line to stroke for a path', () => {
  test('is the arc down the middle of a thin half ring', () => {
    const ring = halfRing(80, 100, 6)
    expect(isClosedThinCrescent(ring)?.ordered).toHaveLength(14)
    expect(centerline(ring)).toEqual(['A-90,-90,90,90,180,-180'])
  })

  test('is a run of points down the middle of a thin band that is not round', () => {
    const top = [0, 40, 80, 120].map((x, index) => ({ x, y: (index % 2) * 10 }))
    const bottom = top.toReversed().map(({ x, y }) => ({ x, y: y + 4 }))
    expect(centerline(outline([...top, ...bottom]))).toEqual(['M120,12', 'L80,2', 'L40,12', 'L0,2'])
  })

  test('is the path itself for any other shape', () => {
    expect(centerline({ ...square(), regions: [] })).toHaveLength(5)
    const hexagon = outline([0, 60, 120, 180, 240, 300].map((angle) => onCircle(50, angle)))
    expect(isClosedThinCrescent(hexagon)).toBeNull()
    const ring = halfRing(80, 100, 6)
    const opened = { ...ring, segments: ring.segments.slice(1) }
    expect(isClosedThinCrescent(opened)).toBeNull()
    const forked = { ...ring, segments: [...ring.segments.slice(1), line(3, 5)] }
    expect(isClosedThinCrescent(forked)).toBeNull()
  })
})

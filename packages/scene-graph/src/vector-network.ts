import { isEqual } from 'es-toolkit/predicate'

import { cloneVectorNetwork, copyVectorRegion } from './copy'
import type { Mat3 } from './matrix'
import type { Vector } from './primitives'
import type { VectorNetwork, VectorSegment } from './types'

export { cloneVectorNetwork }

type SegmentEnds = Pick<VectorSegment, 'start' | 'end'>

/** Puts several networks in one, each still apart from the others. Regions lose their own fills. */
export function mergeVectorNetworks(networks: readonly VectorNetwork[]): VectorNetwork {
  const merged: VectorNetwork = { vertices: [], segments: [], regions: [] }
  for (const network of networks) {
    const { vertices, segments, regions } = cloneVectorNetwork(network)
    const firstVertex = merged.vertices.length
    const firstSegment = merged.segments.length
    for (const vertex of vertices) merged.vertices.push(vertex)
    for (const segment of segments) {
      const start = segment.start + firstVertex
      merged.segments.push({ ...segment, start, end: segment.end + firstVertex })
    }
    for (const { windingRule, loops } of regions) {
      const shifted = loops.map((loop) => loop.map((index) => index + firstSegment))
      merged.regions.push({ windingRule, loops: shifted })
    }
  }
  return merged
}

/** A copy mapped through an affine matrix. Handles are offsets, so they turn but do not move. */
export function transformVectorNetwork(matrix: Mat3, network: VectorNetwork): VectorNetwork {
  const [xx, yx, dx, xy, yy, dy] = matrix
  const turn = ({ x, y }: Vector): Vector => ({ x: xx * x + yx * y, y: xy * x + yy * y })
  return {
    vertices: network.vertices.map((vertex) => {
      const { x, y } = turn(vertex)
      return { ...vertex, x: x + dx, y: y + dy }
    }),
    segments: network.segments.map((segment) => ({
      ...segment,
      tangentStart: turn(segment.tangentStart),
      tangentEnd: turn(segment.tangentEnd)
    })),
    regions: network.regions.map(copyVectorRegion)
  }
}

/** Whether both hold the same points, segments and regions, in the same order. */
export function vectorNetworksEqual(a: VectorNetwork, b: VectorNetwork): boolean {
  return (['vertices', 'segments', 'regions'] as const).every((part) => isEqual(a[part], b[part]))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isPoint(value: unknown): value is Vector {
  return isRecord(value) && Number.isFinite(value.x) && Number.isFinite(value.y)
}

function hasEnds(value: unknown): value is SegmentEnds {
  return isRecord(value) && Number.isInteger(value.start) && Number.isInteger(value.end)
}

function isIndexUnder(count: number, value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < count
}

/** Whether each segment starts or ends where the one before it stopped, from either end. */
function isChain([first, ...rest]: SegmentEnds[]): boolean {
  return [first.end, first.start].some((stop) =>
    rest.every(({ start, end }) => {
      const meets = start === stop || end === stop
      stop = start === stop ? end : start
      return meets
    })
  )
}

function segmentProblems(segment: unknown, index: number, vertexCount: number): string[] {
  const name = `segment[${index}]`
  if (!isRecord(segment)) return [`${name} must be an object`]
  if (!hasEnds(segment)) return [`${name}: start and end must be integers`]
  const problems: string[] = []
  for (const side of ['start', 'end'] as const) {
    const vertex = segment[side]
    if (vertex < 0 || vertex >= vertexCount) {
      problems.push(`${name}: ${side} index ${vertex} out of range`)
    }
  }
  const handles: Record<string, unknown> = segment
  for (const handle of ['tangentStart', 'tangentEnd']) {
    if (handles[handle] !== undefined && !isPoint(handles[handle])) {
      problems.push(`${name}: ${handle} must contain finite x and y numbers`)
    }
  }
  return problems
}

/** `ends` is null when a segment does not tell its own: that problem comes first. */
interface KnownSegments {
  count: number
  ends: SegmentEnds[] | null
}

function loopProblems(loop: unknown, name: string, { count, ends }: KnownSegments): string[] {
  if (!Array.isArray(loop)) return [`${name} must be an array`]
  if (loop.length === 0) return [`${name} must contain at least one segment`]
  const strays = loop.filter((index) => !isIndexUnder(count, index))
  if (strays.length > 0) {
    return strays.map((index) => `${name}: segment index ${String(index)} out of range`)
  }
  if (new Set(loop).size !== loop.length) return [`${name} must not repeat segments`]
  return !ends || isChain(loop.map((index: number) => ends[index]))
    ? []
    : [`${name} segments must form a continuous chain`]
}

function regionProblems(region: unknown, index: number, segments: KnownSegments): string[] {
  const name = `region[${index}]`
  if (!isRecord(region) || !Array.isArray(region.loops)) return [`${name}: loops must be an array`]
  const problems: string[] = []
  if (region.windingRule !== 'NONZERO' && region.windingRule !== 'EVENODD') {
    problems.push(`${name}: windingRule must be NONZERO or EVENODD`)
  }
  if (region.loops.length === 0) problems.push(`${name}: loops must contain at least one loop`)
  const inLoops = region.loops.flatMap((loop: unknown, loopIndex) =>
    loopProblems(loop, `${name}.loop[${loopIndex}]`, segments)
  )
  return [...problems, ...inLoops]
}

/** What keeps a value from being a vector network, one message each; nothing when it is one. */
export function validateVectorNetwork(value: unknown): string[] {
  if (!isRecord(value)) return ['network must be an object']
  const { vertices, segments, regions = [] } = value
  if (!Array.isArray(vertices)) return ['vertices must be an array']
  if (!Array.isArray(segments)) return ['segments must be an array']
  const problems = [
    ...vertices.flatMap((vertex: unknown, index) =>
      isPoint(vertex) ? [] : [`vertex[${index}]: x and y must be finite numbers`]
    ),
    ...segments.flatMap((segment: unknown, index) =>
      segmentProblems(segment, index, vertices.length)
    )
  ]
  if (!Array.isArray(regions)) return [...problems, 'regions must be an array when provided']
  const known = { count: segments.length, ends: segments.every(hasEnds) ? segments : null }
  return [
    ...problems,
    ...regions.flatMap((region: unknown, index) => regionProblems(region, index, known))
  ]
}

/** A network as scripts and agents write it: straight segments may leave out their handles. */
export interface NormalizableVectorNetwork {
  vertices: VectorNetwork['vertices']
  segments: Array<SegmentEnds & Partial<VectorSegment>>
  regions?: VectorNetwork['regions']
}

/** Fills in the handles and regions left out, for what comes from outside the app. */
export function normalizeVectorNetwork({
  vertices,
  segments,
  regions = []
}: NormalizableVectorNetwork): VectorNetwork {
  return {
    vertices,
    segments: segments.map(({ start, end, tangentStart, tangentEnd }) => ({
      start,
      end,
      tangentStart: tangentStart ?? { x: 0, y: 0 },
      tangentEnd: tangentEnd ?? { x: 0, y: 0 }
    })),
    regions
  }
}

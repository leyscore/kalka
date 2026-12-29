import type { VectorNetwork } from '@kalka/scene-graph'

import { remapRegions } from './regions'

/** The segments at each point, by point in the order the segments name them; a loop counts twice. */
export function segmentsAtVertices(
  segments: VectorNetwork['segments']
): ReadonlyMap<number, readonly number[]> {
  const byVertex = new Map<number, number[]>()
  for (const [index, { start, end }] of segments.entries()) {
    for (const vertex of [start, end]) {
      const around = byVertex.get(vertex)
      if (around) around.push(index)
      else byVertex.set(vertex, [index])
    }
  }
  return byVertex
}

/** The points of each separate piece of a path, lone points included. */
export function findConnectedComponents({ vertices, segments }: VectorNetwork): number[][] {
  const neighbors = vertices.map(() => new Set<number>())
  for (const { start, end } of segments) {
    neighbors[start].add(end)
    neighbors[end].add(start)
  }

  const seen = new Set<number>()
  const pieces: number[][] = []
  for (const first of vertices.keys()) {
    const piece: number[] = []
    const waiting = [first]
    for (let vertex = waiting.pop(); vertex !== undefined; vertex = waiting.pop()) {
      if (seen.has(vertex)) continue
      seen.add(vertex)
      piece.push(vertex)
      waiting.push(...neighbors[vertex])
    }
    if (piece.length > 0) pieces.push(piece)
  }
  return pieces
}

/** The segments that go round: taking one of them away leaves its two ends connected. */
function segmentsOnCycles(segments: VectorNetwork['segments']): Set<number> {
  const around = segmentsAtVertices(segments)
  const onCycles = new Set(segments.keys())
  /** When each point was reached, walking as deep as possible before turning back. */
  const reached = new Map<number, number>()
  const arrive = (vertex: number, via?: number) => {
    const order = reached.size
    reached.set(vertex, order)
    // `earliest` is the first point that can be reached from here on without going back.
    return { via, order, earliest: order, left: [...(around.get(vertex) ?? [])] }
  }

  for (const first of around.keys()) {
    if (reached.has(first)) continue
    const steps = [arrive(first)]
    for (let step = steps.at(-1); step; step = steps.at(-1)) {
      const index = step.left.pop()
      if (index === undefined) {
        steps.pop()
        const before = steps.at(-1)
        if (!before || step.via === undefined) continue
        if (step.earliest > before.order) onCycles.delete(step.via)
        before.earliest = Math.min(before.earliest, step.earliest)
      } else if (index !== step.via) {
        const { start, end } = segments[index]
        const next = reached.get(start) === step.order ? end : start
        const order = reached.get(next)
        if (order === undefined) steps.push(arrive(next, index))
        else step.earliest = Math.min(step.earliest, order)
      }
    }
  }
  return onCycles
}

/**
 * The segments that make closed outlines, whatever their order and direction: those on a cycle, in
 * groups that one round trip can cover. That takes an even number of them at every point.
 */
export function closedSegments({ vertices, segments }: Omit<VectorNetwork, 'regions'>) {
  const onCycles = segmentsOnCycles(segments)
  const cyclic = segments.filter((_, index) => onCycles.has(index))
  const around = segmentsAtVertices(cyclic)
  const isEven = (vertex: number) => (around.get(vertex)?.length ?? 0) % 2 === 0
  const groups = findConnectedComponents({ vertices, segments: cyclic, regions: [] })
  const covered = new Set(groups.filter((group) => group.every(isEven)).flat())
  return new Set(cyclic.filter(({ start }) => covered.has(start)))
}

/** The path made of these points and the segments between them. */
export function extractSubNetwork(network: VectorNetwork, vertexIndices: number[]): VectorNetwork {
  const places = new Map(vertexIndices.map((vertex, place) => [vertex, place]))
  const segments: VectorNetwork['segments'] = []
  const newIndexes = new Map<number, number>()
  for (const [index, segment] of network.segments.entries()) {
    const start = places.get(segment.start)
    const end = places.get(segment.end)
    if (start === undefined || end === undefined) continue
    newIndexes.set(index, segments.length)
    const { tangentStart, tangentEnd } = segment
    segments.push({
      start,
      end,
      tangentStart: { ...tangentStart },
      tangentEnd: { ...tangentEnd }
    })
  }
  return {
    vertices: vertexIndices.map((vertex) => ({ ...network.vertices[vertex] })),
    segments,
    regions: remapRegions(network.regions, newIndexes)
  }
}

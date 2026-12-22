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

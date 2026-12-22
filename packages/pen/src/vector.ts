import type { VectorNetwork } from '@kalka/scene-graph'
import { parseSVGPath } from '@kalka/scene-graph/parse-path'
import type { Vector } from '@kalka/scene-graph/primitives'

/** Below this, a side is too short to scale and a scale too close to one to matter. */
const NEGLIGIBLE = 0.01

function extent(values: readonly number[]) {
  const start = values.reduce((least, value) => Math.min(least, value), Infinity)
  const end = values.reduce((most, value) => Math.max(most, value), -Infinity)
  return { start, length: end - start }
}

/** A path's outline, stretched from the origin to fill the size its node has. */
export function pathNetwork(geometry: string, width: number, height: number): VectorNetwork {
  const network = parseSVGPath(geometry)
  const { vertices, segments } = network
  if (vertices.length === 0) return network
  const across = extent(vertices.map(({ x }) => x))
  const down = extent(vertices.map(({ y }) => y))
  if (across.length < NEGLIGIBLE || down.length < NEGLIGIBLE) return network
  const scale = { x: width / across.length, y: height / down.length }
  if (Math.abs(scale.x - 1) < NEGLIGIBLE && Math.abs(scale.y - 1) < NEGLIGIBLE) return network

  const scaled = ({ x, y }: Vector) => ({ x: x * scale.x, y: y * scale.y })
  return {
    ...network,
    vertices: vertices.map((vertex) => ({
      ...vertex,
      ...scaled({ x: vertex.x - across.start, y: vertex.y - down.start })
    })),
    segments: segments.map((segment) => ({
      ...segment,
      tangentStart: scaled(segment.tangentStart),
      tangentEnd: scaled(segment.tangentEnd)
    }))
  }
}

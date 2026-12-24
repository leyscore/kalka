import * as v from 'valibot'

import { cloneVectorNetwork, type SceneNode, type VectorNetwork } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

import type { FigmaAPI } from '#core/figma-api'
import { nodeIdInput, number, oneOf, text } from '#core/tools/input'
import { withStoredLayer } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

import { parseVectorNetworkJSON } from './network'

const withoutPath = (id: string) => ({ error: `Node "${id}" has no vector data` })

/** How an edit moves the points of a path, and what it does to the directions of its handles. */
interface PathMap {
  point: (point: Vector) => Vector
  tangent?: (tangent: Vector) => Vector
}

function mapNetwork(network: VectorNetwork, { point, tangent }: PathMap): VectorNetwork {
  const mapped = cloneVectorNetwork(network)
  for (const vertex of mapped.vertices) Object.assign(vertex, point(vertex))
  if (!tangent) return mapped
  for (const segment of mapped.segments) {
    segment.tangentStart = tangent(segment.tangentStart)
    segment.tangentEnd = tangent(segment.tangentEnd)
  }
  return mapped
}

/** Moves every point of one layer's path, then answers with what the call asked for. */
function editPath<Args extends { id: string }>(
  figma: FigmaAPI,
  args: Args,
  mapFor: (layer: SceneNode) => PathMap
) {
  return withStoredLayer(figma, args.id, (layer) => {
    if (!layer.vectorNetwork) return withoutPath(layer.id)
    const vectorNetwork = mapNetwork(layer.vectorNetwork, mapFor(layer))
    figma.graph.updateNode(layer.id, { vectorNetwork })
    return args
  })
}

export const pathGet = defineTool({
  name: 'path_get',
  description: 'Read the outline of a vector layer: its points and segments, as a VectorNetwork.',
  execution: RUN.read,
  exposure: { webmcp: false },
  input: v.strictObject({ id: nodeIdInput }),
  execute: (figma, { id }) =>
    withStoredLayer(figma, id, ({ vectorNetwork }) =>
      vectorNetwork ? { id, vectorNetwork } : withoutPath(id)
    )
})

export const pathSet = defineTool({
  name: 'path_set',
  description: 'Give a vector layer a new outline, written as a VectorNetwork.',
  execution: RUN.edit,
  input: v.strictObject({
    id: nodeIdInput,
    path: text('The VectorNetwork, as JSON in the shape path_get returns')
  }),
  execute: (figma, { id, path }) =>
    withStoredLayer(figma, id, () => {
      const parsed = parseVectorNetworkJSON(path)
      if ('error' in parsed) return parsed
      figma.graph.updateNode(id, { vectorNetwork: parsed.network })
      return { id }
    })
})

export const pathScale = defineTool({
  name: 'path_scale',
  description:
    'Make the outline of a vector layer larger or smaller around its center. The layer keeps its size.',
  execution: RUN.edit,
  input: v.strictObject({
    id: nodeIdInput,
    factor: number('How many times as large, such as 0.5 for half')
  }),
  execute: (figma, args) =>
    editPath(figma, args, ({ width, height }) => {
      const { factor } = args
      const from = (center: number, at: number) => center + (at - center) * factor
      return {
        point: ({ x, y }) => ({ x: from(width / 2, x), y: from(height / 2, y) }),
        tangent: ({ x, y }) => ({ x: x * factor, y: y * factor })
      }
    })
})

export const pathFlip = defineTool({
  name: 'path_flip',
  description: 'Mirror the outline of a vector layer, left to right or top to bottom.',
  execution: RUN.edit,
  input: v.strictObject({
    id: nodeIdInput,
    axis: oneOf(
      ['horizontal', 'vertical'],
      'horizontal swaps left and right, vertical top and bottom'
    )
  }),
  execute: (figma, args) =>
    editPath(figma, args, ({ width, height }) =>
      args.axis === 'horizontal'
        ? { point: ({ x, y }) => ({ x: width - x, y }), tangent: ({ x, y }) => ({ x: -x, y }) }
        : { point: ({ x, y }) => ({ x, y: height - y }), tangent: ({ x, y }) => ({ x, y: -y }) }
    )
})

export const pathMove = defineTool({
  name: 'path_move',
  description: 'Shift the outline of a vector layer within the layer.',
  execution: RUN.edit,
  input: v.strictObject({
    id: nodeIdInput,
    dx: number('Distance to the right'),
    dy: number('Distance down')
  }),
  execute: (figma, args) =>
    editPath(figma, args, () => ({
      point: ({ x, y }) => ({ x: x + args.dx, y: y + args.dy })
    }))
})

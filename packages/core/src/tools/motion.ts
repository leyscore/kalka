import * as v from 'valibot'

import {
  layerMotionOf,
  layerMotionStyles,
  MOTION_EASINGS,
  MOTION_PROPERTIES,
  type MotionTrack
} from '@kalka/dom-css/export'
import type { SceneNode } from '@kalka/scene-graph'

import { nodeIdInput } from '#core/tools/input'
import { notFound } from '#core/tools/layers'
import { RUN, defineTool } from '#core/tools/schema'

/** The longest a timeline goes, in milliseconds. */
const LAST_MOMENT = 60_000

const time = v.pipe(
  v.number(),
  v.minValue(0),
  v.maxValue(LAST_MOMENT),
  v.description('Milliseconds from when the screen appears')
)
const easing = v.pipe(
  v.optional(v.picklist(MOTION_EASINGS), 'out'),
  v.description('How the value goes from this key to the next; out unless told otherwise')
)
const keysOf = <Value extends v.GenericSchema<unknown, number[]>>(value: Value) =>
  v.pipe(v.array(v.strictObject({ time, value, easing })), v.minLength(1))
const single = v.pipe(
  v.number(),
  v.transform((value) => [value])
)
const pair = v.pipe(v.array(v.number()), v.length(2))

const trackInput = v.variant('property', [
  v.strictObject({ property: v.literal('position'), keys: keysOf(pair) }),
  v.strictObject({
    property: v.picklist(MOTION_PROPERTIES.filter((property) => property !== 'position')),
    keys: keysOf(single)
  })
])

/** A layer's tracks as agents write them: a number, or x and y for a position. */
const listed = (node: Pick<SceneNode, 'id' | 'name' | 'style'>) => ({
  id: node.id,
  name: node.name,
  tracks: (layerMotionOf(node) ?? []).map(({ property, keys }) => ({
    property,
    keys: keys.map((key) => ({
      ...key,
      value: property === 'position' ? key.value : key.value[0]
    }))
  }))
})

export const animateLayers = defineTool({
  name: 'animate_layers',
  description:
    'Animate layers of a screen with keys on its timeline, all in one call. Each layer gets ' +
    'tracks: opacity (0 to 1), position ([x, y] pixels away from its place, [0, 0] at rest), ' +
    'scale (1 at rest), rotation (degrees) and blur (pixels). End on the values at rest so the ' +
    'design lands as drawn, and start layers 60 to 120 ms apart. The tracks replace the animation ' +
    'a layer had; an empty list stops it. The animations play in Present, in exported pages and ' +
    'in the videos the person exports, and can be changed on the timeline.',
  execution: RUN.properties,
  requiresCanvasKit: false,
  input: v.strictObject({
    layers: v.pipe(
      v.array(v.strictObject({ id: nodeIdInput, tracks: v.array(trackInput) })),
      v.minLength(1)
    )
  }),
  execute: ({ graph }, { layers }) => {
    const missing = layers.find(({ id }) => !graph.getNode(id))
    if (missing) return notFound(missing.id)
    const twice = layers.find(
      ({ tracks }) => new Set(tracks.map(({ property }) => property)).size < tracks.length
    )
    if (twice) return { error: `"${twice.id}" has two tracks for one property. Merge their keys` }
    for (const { id, tracks } of layers) {
      const node = graph.getNode(id)
      if (!node) continue
      const styles = layerMotionStyles(graph, node, tracks satisfies MotionTrack[])
      for (const [changed, style] of styles) graph.updateNode(changed, { style })
    }
    return { layers: layers.flatMap(({ id }) => graph.getNode(id) ?? []).map(listed) }
  }
})

export const getAnimations = defineTool({
  name: 'get_animations',
  description:
    'Read the keys of the layers animated on the timeline of a screen, in the shape ' +
    'animate_layers takes.',
  execution: RUN.read,
  requiresCanvasKit: false,
  input: v.strictObject({ id: nodeIdInput }),
  execute: ({ graph }, { id }) => {
    const root = graph.getNode(id)
    if (!root) return notFound(id)
    const layers = [root, ...graph.flattenTree(id).map(({ node }) => node)]
    return { layers: layers.filter(layerMotionOf).map(listed) }
  }
})

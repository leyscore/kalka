import { groupBy, orderBy } from 'es-toolkit/array'
import { meanBy, sumBy } from 'es-toolkit/math'
import * as v from 'valibot'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import type { Size } from '@kalka/scene-graph/primitives'

import { number } from '#core/tools/input'
import { pageLayers } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

import { tally } from './tally'

type Sized = Size & { childCount: number }

/** How much a layer counts toward a cluster, by how far it is from the first one, closest first. */
const LIKENESS = [
  { size: 4, children: 0, worth: 1 },
  { size: 10, children: 1, worth: 0.8 },
  { size: 20, children: 2, worth: 0.6 },
  { size: Infinity, children: Infinity, worth: 0.4 }
]

/** How sure it is that layers are copies of one design, from 0 to 100. */
export function calcClusterConfidence([first, ...others]: Sized[]): number {
  if (others.length === 0) return 100
  const alike = sumBy(others, (other) => {
    const size = Math.abs(other.width - first.width) + Math.abs(other.height - first.height)
    const children = Math.abs(other.childCount - first.childCount)
    const level = LIKENESS.find((limit) => size <= limit.size && children <= limit.children)
    return level?.worth ?? 0
  })
  return Math.round((alike / others.length) * 100)
}

const toTen = (length: number): number => Math.round(length / 10) * 10

/** Layers built the same way read the same: their type, rounded size, and kinds of children. */
export function signatureOf(graph: SceneGraph, layer: SceneNode): string {
  const children = tally(graph.getChildren(layer.id).map((child) => child.type))
    .map(([type, count]) => `${type}:${count}`)
    .sort()
  return `${layer.type}:${toTen(layer.width)}x${toTen(layer.height)}|${children.join(',')}`
}

function describeCluster(signature: string, layers: SceneNode[]) {
  const spread = (axis: keyof Size) => {
    const lengths = layers.map((layer) => layer[axis])
    return Math.round(Math.max(...lengths) - Math.min(...lengths))
  }
  return {
    signature,
    count: layers.length,
    avgWidth: Math.round(meanBy(layers, (layer) => layer.width)),
    avgHeight: Math.round(meanBy(layers, (layer) => layer.height)),
    widthRange: spread('width'),
    heightRange: spread('height'),
    confidence: calcClusterConfidence(
      layers.map(({ width, height, childIds }) => ({ width, height, childCount: childIds.length }))
    ),
    examples: layers.slice(0, 3).map(({ id, name }) => ({ id, name }))
  }
}

export const analyzeClusters = defineTool({
  name: 'analyze_clusters',
  description:
    'Find layers built alike that could become one component: same type, near the same size, same children. Returns each group with a few of its layers.',
  execution: RUN.read,
  exposure: { webmcp: false },
  input: v.strictObject({
    min_count: v.optional(number('How many layers alike make a group (default: 2)')),
    min_size: v.optional(number('Skip layers narrower or lower than this, in px (default: 30)')),
    limit: v.optional(number('How many groups to return, largest first (default: 20)'))
  }),
  execute(figma, { min_count: least = 2, min_size: smallest = 30, limit = 20 }) {
    const layers = pageLayers(figma)
    const candidates = layers.filter(
      ({ type, width, height }) =>
        type !== 'INSTANCE' && type !== 'CANVAS' && !(width < smallest || height < smallest)
    )
    const clusters = Object.entries(groupBy(candidates, (layer) => signatureOf(figma.graph, layer)))
      .filter(([, alike]) => alike.length >= least)
      .map(([signature, alike]) => describeCluster(signature, alike))
    return {
      totalNodes: layers.length,
      clusters: orderBy(clusters, ['count'], ['desc']).slice(0, limit)
    }
  }
})

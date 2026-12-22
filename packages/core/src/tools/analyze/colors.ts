import { orderBy, partition } from 'es-toolkit/array'
import { sumBy } from 'es-toolkit/math'
import * as v from 'valibot'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { colorDistance, colorToHex } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'

import { flag, number } from '#core/tools/input'
import { pageLayers } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

import { analysisLimitInput } from './input'

export interface ColorUsageEntry {
  hex: string
  color: Color
  count: number
  /** The first variable found behind this color; null when every use writes the color out. */
  variableName: string | null
}

/** Colors close enough to be one, and the one of them to keep. */
export interface ColorCluster {
  colors: ColorUsageEntry[]
  suggestedHex: string
  totalCount: number
}

/** The colors a layer shows as solid fills and as strokes, each with the variable behind it. */
function* colorsOf(graph: SceneGraph, layer: SceneNode) {
  const variableAt = (field: string): string | null => {
    const id = layer.boundVariables[field]
    return (id && graph.variables.get(id)?.name) || null
  }
  for (const [at, fill] of layer.fills.entries()) {
    if (fill.visible && fill.type === 'SOLID') {
      yield { color: fill.color, variableName: variableAt(`fills/${at}/color`) }
    }
  }
  for (const [at, stroke] of layer.strokes.entries()) {
    if (stroke.visible) {
      yield { color: stroke.color, variableName: variableAt(`strokes/${at}/color`) }
    }
  }
}

/** Every color of `layers`, the most used first. */
function palette(graph: SceneGraph, layers: readonly SceneNode[]): ColorUsageEntry[] {
  const byHex = new Map<string, ColorUsageEntry>()
  for (const layer of layers) {
    for (const { color, variableName } of colorsOf(graph, layer)) {
      const hex = colorToHex(color)
      const known = byHex.get(hex) ?? { hex, color, count: 0, variableName: null }
      known.count += 1
      known.variableName ??= variableName
      byHex.set(hex, known)
    }
  }
  return orderBy([...byHex.values()], ['count'], ['desc'])
}

/**
 * Groups of colors close enough to be one, for those no variable names. The most used color left
 * gathers those within `threshold` of it, so it is also the one to keep.
 */
export function similarColors(
  colors: readonly ColorUsageEntry[],
  threshold: number
): ColorCluster[] {
  const clusters: ColorCluster[] = []
  let left = colors.filter((entry) => !entry.variableName)
  while (left.length > 0) {
    const [kept, ...others] = left
    const [near, far] = partition(
      others,
      (other) => colorDistance(kept.color, other.color) <= threshold
    )
    left = far
    if (near.length === 0) continue
    const merged = [kept, ...near]
    clusters.push({
      colors: merged,
      suggestedHex: kept.hex,
      totalCount: sumBy(merged, ({ count }) => count)
    })
  }
  return orderBy(clusters, [(cluster) => cluster.colors.length], ['desc'])
}

export const analyzeColors = defineTool({
  name: 'analyze_colors',
  description:
    'Analyze color palette usage across the current page. Shows frequency, variable bindings, and optionally clusters similar colors.',
  execution: RUN.read,
  input: v.strictObject({
    limit: analysisLimitInput,
    show_similar: v.optional(flag('Include similar-color clusters for potential merging')),
    threshold: v.optional(number('Distance threshold for clustering (0-50, default: 15)'))
  }),
  execute(figma, { limit, show_similar: showSimilar, threshold = 15 }) {
    const layers = pageLayers(figma)
    const colors = palette(figma.graph, layers)
    return {
      totalNodes: layers.length,
      uniqueColors: colors.length,
      colors: colors
        .slice(0, limit)
        .map(({ hex, count, variableName }) => ({ hex, count, variableName })),
      ...(showSimilar && {
        similarClusters: similarColors(colors, threshold).map((cluster) => ({
          colors: cluster.colors.map(({ hex }) => hex),
          totalCount: cluster.totalCount,
          suggestedHex: cluster.suggestedHex
        }))
      })
    }
  }
})

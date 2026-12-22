import { groupBy, orderBy } from 'es-toolkit/array'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { colorToHex } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'

import { signatureOf } from '#core/tools/analyze/clusters'
import { similarColors, type ColorCluster, type ColorUsageEntry } from '#core/tools/analyze/colors'
import {
  computeOverlaps,
  type AnalyzeOverlapsArgs,
  type AnalyzeOverlapsResult
} from '#core/tools/analyze/overlaps'
import { tally } from '#core/tools/analyze/tally'
import { usedStyles, type TypographyStyle } from '#core/tools/analyze/typography'

import type { RPCCommand } from './command'
import { documentLayers, identify, sizeOf, type SizedLayer } from './layers'

export type { AnalyzeOverlapsArgs, AnalyzeOverlapsResult } from '#core/tools/analyze/overlaps'
export type { TypographyStyle } from '#core/tools/analyze/typography'

export interface AnalyzeColorsArgs {
  /** Whether to group the colors that are close enough to be one. */
  similar?: boolean
  /** How far apart two colors of a group may be. */
  threshold?: number
}

export interface AnalyzeColorsResult {
  /** The most used first. */
  colors: ColorUsageEntry[]
  totalNodes: number
  clusters: ColorCluster[]
}

/** The colors a layer paints with: its solid fills, its strokes and its effects. */
function paintedColors({ fills, strokes, effects }: SceneNode): Color[] {
  return [...fills.filter(({ type }) => type === 'SOLID'), ...strokes, ...effects].flatMap(
    ({ visible, color }) => (visible ? color : [])
  )
}

/** The color variables a layer is bound to, each with the color it stands for now. */
function* boundColors(graph: SceneGraph, { boundVariables }: SceneNode) {
  for (const [property, id] of Object.entries(boundVariables)) {
    const name = /fill|stroke|color/.test(property) && graph.variables.get(id)?.name
    const color = name === false || name === undefined ? null : graph.resolveColorVariable(id)
    if (name && color) yield { name, color }
  }
}

const hexOf = (color: Color): string => colorToHex(color).toLowerCase()

export const analyzeColorsCommand: RPCCommand<AnalyzeColorsArgs, AnalyzeColorsResult> = {
  name: 'analyze_colors',
  execute(graph, { similar = false, threshold = 15 }) {
    const byHex = new Map<string, ColorUsageEntry>()
    let totalNodes = 0
    for (const layer of documentLayers(graph)) {
      totalNodes += 1
      for (const color of paintedColors(layer)) {
        const hex = hexOf(color)
        const entry = byHex.get(hex)
        if (entry) entry.count += 1
        else byHex.set(hex, { hex, color, count: 1, variableName: null })
      }
      for (const { name, color } of boundColors(graph, layer)) {
        const entry = byHex.get(hexOf(color))
        if (entry) entry.variableName = name
      }
    }
    const colors = orderBy([...byHex.values()], ['count'], ['desc'])
    return { colors, totalNodes, clusters: similar ? similarColors(colors, threshold) : [] }
  }
}

export type AnalyzeTypographyArgs = Record<string, never>

export interface AnalyzeTypographyResult {
  /** The most used first. */
  styles: TypographyStyle[]
  totalTextNodes: number
}

export const analyzeTypographyCommand: RPCCommand<AnalyzeTypographyArgs, AnalyzeTypographyResult> =
  {
    name: 'analyze_typography',
    execute(graph) {
      const texts = graph.nodesOfType('TEXT')
      const styles = usedStyles(texts, ({ lineHeight }) =>
        lineHeight === null ? 'auto' : `${lineHeight}px`
      )
      return { styles, totalTextNodes: texts.length }
    }
  }

export interface SpacingValue {
  value: number
  count: number
}

export interface AnalyzeSpacingResult {
  /** Distances between children, between their lines too, the most used first. */
  gaps: SpacingValue[]
  paddings: SpacingValue[]
  /** How many layers place their children. */
  totalNodes: number
}

const usesOf = (distances: number[]): SpacingValue[] =>
  tally(distances.filter((distance) => distance > 0)).map(([value, count]) => ({ value, count }))

export const analyzeSpacingCommand: RPCCommand<void, AnalyzeSpacingResult> = {
  name: 'analyze_spacing',
  execute(graph) {
    const layouts = [...documentLayers(graph)].filter(({ layoutMode }) => layoutMode !== 'NONE')
    return {
      gaps: usesOf(layouts.flatMap((layer) => [layer.itemSpacing, layer.counterAxisSpacing])),
      paddings: usesOf(
        layouts.flatMap((layer) => [
          layer.paddingTop,
          layer.paddingRight,
          layer.paddingBottom,
          layer.paddingLeft
        ])
      ),
      totalNodes: layouts.length
    }
  }
}

export interface AnalyzeClustersArgs {
  /** The most groups to return. */
  limit?: number
  /** The smallest width and height a layer of a group has. */
  minSize?: number
  /** The fewest layers that make a group. */
  minCount?: number
}

export interface AnalyzeClustersResult {
  /** Layers built the same way, the largest group first. */
  clusters: Array<{ signature: string; nodes: Array<SizedLayer & { childCount: number }> }>
  totalNodes: number
}

export const analyzeClustersCommand: RPCCommand<AnalyzeClustersArgs, AnalyzeClustersResult> = {
  name: 'analyze_clusters',
  execute(graph, { limit = 20, minSize = 30, minCount = 2 }) {
    const layers = [...documentLayers(graph)]
    const candidates = layers.filter(
      ({ width, height, childIds }) => childIds.length > 0 && Math.min(width, height) >= minSize
    )
    const clusters = Object.entries(groupBy(candidates, (layer) => signatureOf(graph, layer)))
      .filter(([, alike]) => alike.length >= minCount)
      .map(([signature, alike]) => ({
        signature,
        nodes: alike.map((layer) => ({
          ...identify(layer),
          ...sizeOf(layer),
          childCount: layer.childIds.length
        }))
      }))
    return {
      clusters: orderBy(clusters, [({ nodes }) => nodes.length], ['desc']).slice(0, limit),
      totalNodes: layers.length
    }
  }
}

export const analyzeOverlapsCommand: RPCCommand<AnalyzeOverlapsArgs, AnalyzeOverlapsResult> = {
  name: 'analyze_overlaps',
  execute: computeOverlaps
}

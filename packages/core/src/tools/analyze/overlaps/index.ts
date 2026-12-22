import { compact, sortBy } from 'es-toolkit/array'
import * as v from 'valibot'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { flag, number, oneOf, text } from '#core/tools/input'
import { RUN, defineTool } from '#core/tools/schema'

import { overlappingPairs, parentOverflow, type OverlapItem } from './findings'
import {
  VALID_OVERLAP_SCOPES,
  VALID_OVERLAP_SEVERITIES,
  parseOverlapCategories,
  parseOverlapScope,
  parseOverlapSeverity,
  severityRank,
  type OverlapCategory,
  type OverlapScope,
  type OverlapSeverity
} from './params'
import { placeLayers, type PlacedLayer } from './placement'

export type { OverlapIntersection, OverlapItem, OverlapNodeSummary } from './findings'
export type { OverlapCategory, OverlapScope, OverlapSeverity } from './params'

const DEFAULT_LIMIT = 100

export interface AnalyzeOverlapsArgs {
  scope?: OverlapScope
  /** Comma-separated categories. */
  category?: string
  /** The least serious severity to keep. */
  severity?: OverlapSeverity
  min_area?: number
  min_ratio?: number
  include_hidden?: boolean
  include_locked?: boolean
  include_absolute?: boolean
  limit?: number
  /** Page name, read only without a `page_id`. */
  page?: string
  page_id?: string
  /** Comma-separated layer types. */
  type?: string
}

export interface AnalyzeOverlapsSummary {
  totalNodes: number
  analyzedNodes: number
  overlapCount: number
  byCategory: Record<OverlapCategory, number>
  bySeverity: Record<OverlapSeverity, number>
}

export interface AnalyzeOverlapsResult {
  overlaps: OverlapItem[]
  summary: AnalyzeOverlapsSummary
}

/** The page that holds a layer, or the layer itself when it is a page. */
export function findPageId(graph: SceneGraph, node: SceneNode): string | null {
  let current: SceneNode | undefined = node
  while (current && current.type !== 'CANVAS') {
    current = current.parentId ? graph.getNode(current.parentId) : undefined
  }
  return current?.id ?? null
}

export function findPageIdByName(graph: SceneGraph, name: string | undefined): string | undefined {
  return name ? graph.getPages().find((page) => page.name === name)?.id : undefined
}

/**
 * Layers of a page that cover each other or stick out of their parent, worst first. Hidden, locked
 * and absolutely positioned layers are left out unless asked for. The counts cover every finding,
 * including those past the limit.
 */
export function computeOverlaps(
  graph: SceneGraph,
  args: AnalyzeOverlapsArgs = {}
): AnalyzeOverlapsResult {
  const page = pageToAnalyze(graph, args)
  const layers = page ? placeLayers(graph, page) : []
  const analyzed = layers.filter(isAnalyzed(args))
  const scope = parseOverlapScope(args.scope) ?? 'all'

  const overflows =
    scope === 'all' || scope === 'inside-parent'
      ? analyzed.flatMap((layer) => parentOverflow(layer) ?? [])
      : []
  const kept = [...overflows, ...overlappingPairs(analyzed, scope)].filter(isKept(args))

  const byCategory = { 'sibling-overlap': 0, 'parent-overflow': 0, overlay: 0 }
  const bySeverity = { critical: 0, major: 0, minor: 0, info: 0 }
  for (const { category, severity } of kept) {
    byCategory[category] += 1
    bySeverity[severity] += 1
  }

  const worstFirst = sortBy(kept, [({ severity }) => severityRank(severity), ({ area }) => -area])
  return {
    overlaps: worstFirst.slice(0, atLeastZero(args.limit, DEFAULT_LIMIT)),
    summary: {
      totalNodes: layers.length,
      analyzedNodes: analyzed.length,
      overlapCount: kept.length,
      byCategory,
      bySeverity
    }
  }
}

function pageToAnalyze(graph: SceneGraph, args: AnalyzeOverlapsArgs): SceneNode | undefined {
  const name = args.page?.trim()
  const id =
    args.page_id?.trim() || (name ? findPageIdByName(graph, name) : graph.getPages().at(0)?.id)
  const page = id ? graph.getNode(id) : undefined
  return page?.type === 'CANVAS' ? page : undefined
}

function isAnalyzed(args: AnalyzeOverlapsArgs): (layer: PlacedLayer) => boolean {
  const types = compact((args.type ?? '').split(',').map((type) => type.trim().toUpperCase()))
  return ({ node, hidden, locked }) =>
    (args.include_hidden === true || !hidden) &&
    (args.include_locked === true || !locked) &&
    (args.include_absolute === true || node.layoutPositioning !== 'ABSOLUTE') &&
    (types.length === 0 || types.includes(node.type))
}

function isKept(args: AnalyzeOverlapsArgs): (item: OverlapItem) => boolean {
  const minArea = atLeastZero(args.min_area, 0)
  const minRatio = Math.min(1, atLeastZero(args.min_ratio, 0))
  const categories = parseOverlapCategories(args.category)
  const leastSerious = severityRank(parseOverlapSeverity(args.severity) ?? 'info')
  return ({ area, ratio, category, severity }) =>
    area >= minArea &&
    ratio >= minRatio &&
    (!categories || categories.includes(category)) &&
    severityRank(severity) <= leastSerious
}

/** `value` as a number of zero or more; `fallback` when it is not a number. */
function atLeastZero(value: number | undefined, fallback: number): number {
  const amount = Number(value)
  return Math.max(0, Number.isFinite(amount) ? amount : fallback)
}

export const analyzeOverlaps = defineTool({
  name: 'analyze_overlaps',
  description:
    'Detect visual overlaps and layout overflows across the current page. Useful for finding content that covers footers, text that bleeds outside frames, and accidental sibling overlaps.',
  execution: RUN.read,
  exposure: { webmcp: false },
  input: v.strictObject({
    scope: v.optional(
      oneOf(
        VALID_OVERLAP_SCOPES,
        `Which pairs to inspect: ${VALID_OVERLAP_SCOPES.join(', ')} (default: all)`
      ),
      'all'
    ),
    category: v.optional(
      text('Comma-separated categories: sibling-overlap, parent-overflow, overlay (default: all)')
    ),
    severity: v.optional(
      oneOf(
        VALID_OVERLAP_SEVERITIES,
        `Minimum severity to include: ${VALID_OVERLAP_SEVERITIES.join(', ')} (default: info)`
      ),
      'info'
    ),
    min_area: v.optional(number('Minimum overlap area in square pixels (default: 0)')),
    min_ratio: v.optional(
      number('Minimum overlap ratio relative to the smaller node, 0.0–1.0 (default: 0)')
    ),
    include_hidden: v.optional(flag('Include hidden nodes in the analysis')),
    include_locked: v.optional(flag('Include locked nodes in the analysis')),
    include_absolute: v.optional(flag('Include absolutely-positioned nodes in the analysis')),
    page: v.optional(text('Limit analysis to nodes on the named page')),
    page_id: v.optional(
      text('Limit analysis to nodes on the page with this stable ID (takes precedence over page)')
    ),
    type: v.optional(text('Comma-separated node types to analyze, e.g. FRAME,TEXT')),
    limit: v.optional(number('Maximum overlap findings to return (default: 100)'), DEFAULT_LIMIT)
  }),
  execute: (figma, args) =>
    computeOverlaps(figma.graph, {
      ...args,
      page_id: args.page_id ?? (args.page ? undefined : figma.currentPageId)
    })
})

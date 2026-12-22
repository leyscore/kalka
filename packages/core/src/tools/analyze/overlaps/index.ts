import { compact, sortBy } from 'es-toolkit/array'
import * as v from 'valibot'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { flag, number, oneOf, text } from '#core/tools/input'
import { RUN, defineTool } from '#core/tools/schema'

import { overlappingPairs, parentOverflow, type OverlapItem } from './findings'
import {
  VALID_OVERLAP_CATEGORIES,
  VALID_OVERLAP_SCOPES,
  VALID_OVERLAP_SEVERITIES,
  parseOverlapCategories,
  parseOverlapScope,
  parseOverlapSeverity,
  severityRank,
  type OverlapCategory,
  type OverlapSeverity
} from './params'
import { placeLayers, type PlacedLayer } from './placement'

export type { OverlapIntersection, OverlapItem, OverlapNodeSummary } from './findings'
export type { OverlapCategory, OverlapScope, OverlapSeverity } from './params'

const DEFAULT_LIMIT = 100

/** What to look at, and which findings to keep of it. */
const overlapInput = v.strictObject({
  page_id: v.optional(
    text('Page to check, by ID; the one to use when the ID is known, as it wins over page')
  ),
  page: v.optional(text('Page to check, by name (default: the current page)')),
  scope: v.optional(
    oneOf(
      VALID_OVERLAP_SCOPES,
      `Layers to compare with each other: ${VALID_OVERLAP_SCOPES.join(', ')} (default: all)`
    ),
    'all'
  ),
  type: v.optional(text('Layer types to check, separated by commas, such as TEXT,FRAME')),
  include_absolute: v.optional(flag('Also check layers with absolute positioning')),
  include_hidden: v.optional(flag('Also check hidden layers')),
  include_locked: v.optional(flag('Also check locked layers')),
  category: v.optional(
    text(`Kinds of finding, separated by commas: ${VALID_OVERLAP_CATEGORIES.join(', ')}`)
  ),
  severity: v.optional(
    oneOf(
      VALID_OVERLAP_SEVERITIES,
      `The least serious finding to report: ${VALID_OVERLAP_SEVERITIES.join(', ')} (default: info)`
    ),
    'info'
  ),
  min_area: v.optional(number('Leave out findings smaller than this, in px² (default: 0)')),
  min_ratio: v.optional(
    number('Leave out findings that cover less of the smaller layer, from 0 to 1 (default: 0)')
  ),
  limit: v.optional(
    number(`How many findings to return, worst first (default: ${DEFAULT_LIMIT})`),
    DEFAULT_LIMIT
  )
})

export type AnalyzeOverlapsArgs = Partial<v.InferOutput<typeof overlapInput>>

export interface AnalyzeOverlapsResult {
  overlaps: OverlapItem[]
  /** Counts of every finding, those past the limit too. */
  summary: Record<'totalNodes' | 'analyzedNodes' | 'overlapCount', number> & {
    byCategory: Record<OverlapCategory, number>
    bySeverity: Record<OverlapSeverity, number>
  }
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
  execution: RUN.read,
  exposure: { webmcp: false },
  description:
    'Find layers of a page that cover each other or stick out of their frame, worst first: text spilling out of a card, content over a footer, siblings placed on top of one another. Backdrops and dialogs are reported apart, as overlay.',
  input: overlapInput,
  execute({ graph, currentPageId }, args) {
    const here = args.page ? undefined : currentPageId
    return computeOverlaps(graph, { ...args, page_id: args.page_id ?? here })
  }
})

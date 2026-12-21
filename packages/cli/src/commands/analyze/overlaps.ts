import type { AnalyzeOverlapsResult } from '@kalka/core/rpc'
import {
  VALID_OVERLAP_CATEGORIES,
  VALID_OVERLAP_SCOPES,
  VALID_OVERLAP_SEVERITIES
} from '@kalka/core/tools'

import { documentCommand } from '#cli/document-command'
import { kv, list, summary } from '#cli/format'
import { heading, stop } from '#cli/output'

const options = {
  scope: {
    type: 'string',
    description: 'Which pairs to inspect: all, same-parent, cross-parent, top-level, inside-parent',
    default: 'all'
  },
  category: {
    type: 'string',
    description: 'Comma-separated categories: sibling-overlap, parent-overflow, overlay'
  },
  severity: {
    type: 'string',
    description: 'Minimum severity to include: critical, major, minor, info',
    default: 'info'
  },
  'min-area': { type: 'string', description: 'Minimum overlap area in square pixels' },
  'min-ratio': {
    type: 'string',
    description: 'Minimum overlap ratio relative to the smaller node, 0.0–1.0'
  },
  'include-hidden': { type: 'boolean', description: 'Include hidden nodes in the analysis' },
  'include-locked': { type: 'boolean', description: 'Include locked nodes in the analysis' },
  'include-absolute': {
    type: 'boolean',
    description: 'Include absolutely-positioned nodes in the analysis'
  },
  page: { type: 'string', description: 'Limit analysis to nodes on the named page' },
  'page-id': {
    type: 'string',
    description: 'Limit analysis to nodes on the page with this stable ID'
  },
  type: {
    type: 'string',
    description: 'Comma-separated node types to analyze, e.g. FRAME,TEXT'
  },
  limit: { type: 'string', description: 'Maximum overlap findings to show', default: '100' }
} as const

/** One of `values`, in any case. */
function choice(name: string, asked: string, values: readonly string[]): string {
  const value = asked.toLowerCase()
  if (values.includes(value)) return value
  return stop(`Invalid ${name} "${asked}". Must be one of: ${values.join(', ')}`)
}

/** Refuses categories that do not exist; the command reads the list itself. */
function checkCategories(asked: string): void {
  const names = asked
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter((name) => name !== '')
  const known: readonly string[] = VALID_OVERLAP_CATEGORIES
  const unknown = names.filter((name) => !known.includes(name))
  if (unknown.length === 0) return
  // With no category left to analyze, the message is about them all.
  const several = unknown.length > 1 || unknown.length === names.length
  stop(
    `Invalid ${several ? 'categories' : 'category'}: ${unknown.join(', ')}. Must be one or more of: ${known.join(', ')}`
  )
}

function numberWhere(value: string, holds: (number: number) => boolean, message: string): number {
  const number = Number(value)
  return holds(number) ? number : stop(message)
}

function countsLabel(counts: Record<string, number>): string {
  const found = Object.entries(counts).filter(([, count]) => count > 0)
  return found.map(([name, count]) => `${name}: ${count}`).join(', ') || 'none'
}

type Overlap = AnalyzeOverlapsResult['overlaps'][number]

const layerLabel = ({ type, name, id }: Overlap['nodeA']) => `${type} "${name}" (${id})`

function overlapRow(overlap: Overlap) {
  return {
    header: `[${overlap.severity}] ${overlap.category}`,
    details: {
      message: overlap.message,
      area: `${overlap.area}px`,
      ratio: `${(overlap.ratio * 100).toFixed(1)}%`,
      a: layerLabel(overlap.nodeA),
      b: layerLabel(overlap.nodeB),
      suggestion: overlap.suggestion
    }
  }
}

export default documentCommand({
  description: 'Detect visual overlaps and layout overflows',
  options,
  rpc: 'analyze_overlaps',
  request: (args) => {
    const request: Record<string, unknown> = {
      scope: choice('scope', args.scope, VALID_OVERLAP_SCOPES),
      severity: choice('severity', args.severity, VALID_OVERLAP_SEVERITIES),
      limit: numberWhere(
        args.limit,
        (limit) => Number.isInteger(limit) && limit > 0,
        '--limit must be a positive integer'
      )
    }
    if (args.category) {
      checkCategories(args.category)
      request.category = args.category
    }
    if (args['min-area']) {
      request.min_area = numberWhere(
        args['min-area'],
        (area) => Number.isFinite(area) && area >= 0,
        '--min-area must be a non-negative number'
      )
    }
    if (args['min-ratio']) {
      request.min_ratio = numberWhere(
        args['min-ratio'],
        (ratio) => ratio >= 0 && ratio <= 1,
        '--min-ratio must be a number between 0.0 and 1.0'
      )
    }
    if (args['include-hidden']) request.include_hidden = true
    if (args['include-locked']) request.include_locked = true
    if (args['include-absolute']) request.include_absolute = true
    if (args.page) request.page = args.page
    if (args['page-id']) request.page_id = args['page-id']
    if (args.type) request.type = args.type
    return request
  },
  report: ({ overlaps, summary: totals }: AnalyzeOverlapsResult) => {
    const { overlapCount, analyzedNodes, totalNodes, byCategory, bySeverity } = totals
    if (overlapCount === 0) {
      return `${kv('status', 'No overlaps found')}\n${summary({ 'analyzed nodes': analyzedNodes })}`
    }
    const shown = overlaps.length === overlapCount ? '' : ` (${overlaps.length} shown)`
    return [
      heading(`Overlaps — ${overlapCount} found${shown}`),
      list(overlaps.map(overlapRow)),
      [
        summary({ 'analyzed nodes': analyzedNodes, 'total nodes': totalNodes }),
        kv('by category', countsLabel(byCategory)),
        kv('by severity', countsLabel(bySeverity))
      ].join('\n')
    ]
  }
})

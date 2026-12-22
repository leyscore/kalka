import { partition } from 'es-toolkit/array'

import type { AnalyzeColorsResult } from '@kalka/core/rpc'

import { documentCommand } from '#cli/document-command'
import { histogram, list, summary } from '#cli/format'
import { heading } from '#cli/output'

const options = {
  limit: { type: 'string', description: 'Max colors to show', default: '30' },
  threshold: {
    type: 'string',
    description: 'Distance threshold for clustering similar colors (0–50)',
    default: '15'
  },
  similar: { type: 'boolean', description: 'Show similar color clusters' }
} as const

const CLUSTERS_SHOWN = 10

export default documentCommand({
  description: 'Analyze color palette usage',
  options,
  rpc: 'analyze_colors',
  request: ({ threshold, similar }) => ({ threshold: Number(threshold), similar }),
  report: ({ colors, clusters }: AnalyzeColorsResult, { limit, similar }) => {
    if (colors.length === 0) return 'No colors found.'
    const [fromVariables, hardcoded] = partition(colors, (color) => Boolean(color.variableName))
    const bars = colors.slice(0, Number(limit)).map(({ hex, count, variableName }) => ({
      label: hex,
      value: count,
      tag: variableName ? `$${variableName}` : undefined
    }))
    const blocks = [
      heading('Colors by usage'),
      histogram(bars),
      summary({
        'unique colors': colors.length,
        'from variables': fromVariables.length,
        hardcoded: hardcoded.length
      })
    ]
    if (!similar || clusters.length === 0) return blocks
    const rows = clusters.slice(0, CLUSTERS_SHOWN).map((cluster) => ({
      header: cluster.colors.map(({ hex }) => hex).join(', '),
      details: { suggest: cluster.suggestedHex, total: `${cluster.totalCount}×` }
    }))
    return [...blocks, heading('Similar colors (consider merging)'), list(rows)]
  }
})

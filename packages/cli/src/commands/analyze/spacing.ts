import type { AnalyzeSpacingResult } from '@kalka/core/rpc'

import { documentCommand } from '#cli/document-command'
import { histogram, kv, summary } from '#cli/format'
import { option } from '#cli/options'
import { heading } from '#cli/output'

const options = {
  grid: option('Base grid size to check against', { default: '8' })
} as const

const VALUES_SHOWN = 15

type SpacingValues = AnalyzeSpacingResult['gaps']

export default documentCommand({
  description: 'Analyze spacing values (gap, padding)',
  options,
  rpc: 'analyze_spacing',
  report: ({ gaps, paddings }: AnalyzeSpacingResult, args) => {
    const grid = Number(args.grid)
    const isOff = ({ value }: SpacingValues[number]) => value % grid !== 0
    const chart = (title: string, values: SpacingValues) => {
      if (values.length === 0) return []
      const bars = values.slice(0, VALUES_SHOWN).map((entry) => ({
        label: `${String(entry.value).padStart(4)}px`,
        value: entry.count,
        suffix: isOff(entry) ? '⚠' : undefined
      }))
      return [heading(title), histogram(bars)]
    }
    const offGrid = (name: string, values: SpacingValues) => {
      const off = values.filter(isOff).map(({ value }) => `${value}px`)
      return off.length > 0 ? [kv(name, off.join(', '))] : []
    }

    if (gaps.length + paddings.length === 0) return ['No auto-layout nodes with spacing found.']
    const warnings = [...offGrid('Gaps', gaps), ...offGrid('Paddings', paddings)]
    return [
      ...chart('Gap values', gaps),
      ...chart('Padding values', paddings),
      summary({ 'gap values': gaps.length, 'padding values': paddings.length }),
      warnings.length > 0
        ? [heading(`⚠ Off-grid values (not ÷${grid}px)`), ...warnings].join('\n')
        : undefined
    ]
  }
})

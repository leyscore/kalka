import { orderBy } from 'es-toolkit/array'

import type { AnalyzeTypographyResult, TypographyStyle } from '@kalka/core/rpc'

import { documentCommand } from '#cli/document-command'
import { histogram, summary } from '#cli/format'
import { heading } from '#cli/output'

const options = {
  'group-by': {
    type: 'string',
    description: 'Group by: family, size, weight (default: show all styles)'
  },
  limit: { type: 'string', description: 'Max styles to show', default: '30' }
} as const

const WEIGHT_NAMES = [
  'Thin',
  'ExtraLight',
  'Light',
  'Regular',
  'Medium',
  'SemiBold',
  'Bold',
  'ExtraBold',
  'Black'
]

/** The name of the hundred a weight falls in: 350 is as Regular as 400. */
function weightName(weight: number): string {
  const step = Math.min(Math.max(Math.ceil(weight / 100), 1), WEIGHT_NAMES.length)
  return WEIGHT_NAMES[step - 1]
}

/** How many layers have each value of a property, in the order the styles bring them. */
function layersPer<Value>(
  styles: readonly TypographyStyle[],
  valueOf: (style: TypographyStyle) => Value
): Array<{ value: Value; layers: number }> {
  const layersOf = new Map<Value, number>()
  for (const style of styles) {
    const value = valueOf(style)
    layersOf.set(value, (layersOf.get(value) ?? 0) + style.count)
  }
  return [...layersOf].map(([value, layers]) => ({ value, layers }))
}

function bars(styles: readonly TypographyStyle[], groupBy: string | undefined, limit: number) {
  switch (groupBy) {
    case 'family': {
      const families = orderBy(
        layersPer(styles, (style) => style.family),
        ['layers'],
        ['desc']
      )
      return {
        title: 'Font families',
        items: families.map(({ value, layers }) => ({ label: value, value: layers }))
      }
    }
    case 'size': {
      const sizes = orderBy(
        layersPer(styles, (style) => style.size),
        ['value'],
        ['asc']
      )
      return {
        title: 'Font sizes',
        items: sizes.map(({ value, layers }) => ({ label: `${value}px`, value: layers }))
      }
    }
    case 'weight': {
      const weights = orderBy(
        layersPer(styles, (style) => style.weight),
        ['layers'],
        ['desc']
      )
      return {
        title: 'Font weights',
        items: weights.map(({ value, layers }) => ({
          label: `${value} ${weightName(value)}`,
          value: layers
        }))
      }
    }
    default:
      return {
        title: 'Typography styles',
        items: styles.slice(0, limit).map(({ family, size, weight, lineHeight, count }) => ({
          label: `${family} ${size}px ${weightName(weight)}${lineHeight === 'auto' ? '' : ` / ${lineHeight}`}`,
          value: count
        }))
      }
  }
}

export default documentCommand({
  description: 'Analyze typography usage',
  options,
  rpc: 'analyze_typography',
  request: () => ({}),
  report: ({ styles, totalTextNodes }: AnalyzeTypographyResult, args) => {
    if (styles.length === 0) return 'No text nodes found.'
    const { title, items } = bars(styles, args['group-by'], Number(args.limit))
    return [
      heading(title),
      histogram(items),
      summary({ 'unique styles': styles.length, 'text nodes': totalTextNodes })
    ]
  }
})

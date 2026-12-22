import { orderBy, sortBy } from 'es-toolkit/array'
import * as v from 'valibot'

import type { SceneNode } from '@kalka/scene-graph'

import { oneOf } from '#core/tools/input'
import { pageLayers } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

import { analysisLimitInput } from './input'

export interface TypographyStyle {
  /** How many text layers use it. */
  count: number
  family: string
  weight: number
  size: number
  lineHeight: string
}

/** The styles in use, the most frequent first, with line heights as `writeLineHeight` puts them. */
export function usedStyles(
  texts: readonly SceneNode[],
  writeLineHeight: (text: SceneNode) => string
): TypographyStyle[] {
  const styles = new Map<string, TypographyStyle>()
  for (const text of texts) {
    const { fontFamily: family, fontSize: size, fontWeight: weight } = text
    const lineHeight = writeLineHeight(text)
    const key = JSON.stringify([family, size, weight, lineHeight])
    const count = (styles.get(key)?.count ?? 0) + 1
    styles.set(key, { family, size, weight, lineHeight, count })
  }
  return orderBy([...styles.values()], ['count'], ['desc'])
}

/** How many layers share each value of one property: sizes in order, the rest by frequency. */
function groupStyles(styles: readonly TypographyStyle[], property: 'family' | 'size' | 'weight') {
  const counts = new Map<string | number, number>()
  for (const style of styles) {
    counts.set(style[property], (counts.get(style[property]) ?? 0) + style.count)
  }
  const groups = [...counts].map(([value, count]) => ({ [property]: value, count }))
  return property === 'size' ? sortBy(groups, ['size']) : orderBy(groups, ['count'], ['desc'])
}

export const analyzeTypography = defineTool({
  name: 'analyze_typography',
  description:
    'List the text styles the current page uses, and how many layers use each: family, size, weight and line height.',
  execution: RUN.read,
  input: v.strictObject({
    limit: analysisLimitInput,
    group_by: v.optional(
      oneOf(['family', 'size', 'weight'], 'Count by this property alone instead')
    )
  }),
  execute(figma, { limit, group_by: property }) {
    const texts = pageLayers(figma).filter((layer) => layer.type === 'TEXT')
    const styles = usedStyles(texts, ({ lineHeight }) => String(lineHeight ?? 'auto'))
    const totalTextNodes = texts.length
    return property
      ? { totalTextNodes, groups: groupStyles(styles, property) }
      : { totalTextNodes, uniqueStyles: styles.length, styles: styles.slice(0, limit) }
  }
})

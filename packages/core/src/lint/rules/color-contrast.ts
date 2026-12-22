import type { Color } from '@kalka/scene-graph'
import { colorToHex, compositeOver, contrastRatio } from '@kalka/scene-graph/color'

import { defineRule } from '#core/lint/rule'

const MIN_CONTRAST = 4.5

export default defineRule({
  meta: {
    id: 'color-contrast',
    category: 'accessibility',
    severity: 'error',
    description: 'Text must have sufficient contrast against its background'
  },
  match: ['TEXT'],
  check(node, context) {
    const textFill = node.fills.find((fill) => fill.type === 'SOLID' && fill.visible)
    if (!textFill?.color) return
    // Translucent paint between the text and the first opaque colour, nearest first.
    const translucent: Array<{ color: Color; alpha: number }> = []
    let ground: Color | undefined
    for (
      let parent = context.getParent(node);
      parent && !ground;
      parent = context.getParent(parent)
    ) {
      for (const fill of parent.fills.toReversed()) {
        if (!fill.visible || fill.opacity === 0) continue
        // A gradient or a picture has no one colour to measure the text against.
        if (fill.type !== 'SOLID' || !fill.color) return
        const alpha = fill.color.a * fill.opacity
        if (alpha >= 1) {
          ground = fill.color
          break
        }
        translucent.push({ color: fill.color, alpha })
      }
    }
    if (!ground) return
    const background = translucent.reduceRight(
      (under, { color, alpha }) => compositeOver(color, under, alpha),
      ground
    )
    const foreground = compositeOver(
      textFill.color,
      background,
      textFill.color.a * textFill.opacity
    )
    const ratio = contrastRatio(foreground, background)
    if (ratio >= MIN_CONTRAST) return
    context.report({
      node,
      message: `Contrast ratio ${ratio.toFixed(2)}:1 is below WCAG AA`,
      suggest: 'Increase contrast between text and background',
      data: {
        ratio: Math.floor(ratio * 100) / 100,
        minRatio: MIN_CONTRAST,
        foreground: colorToHex(foreground),
        background: colorToHex(background)
      }
    })
  }
})

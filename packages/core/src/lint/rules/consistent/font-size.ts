import { defineRule } from '#core/lint/rule'
import { bindFix, systemMatch } from '#core/lint/system'

/**
 * Text sizes against the design system's type scale. Without font size variables there is no
 * scale to hold text to, and the rule stays quiet.
 */
export default defineRule({
  meta: {
    id: 'consistent-font-size',
    category: 'typography',
    description: 'Text sizes should come from the design system'
  },
  match: ['TEXT'],
  check(node, context) {
    const system = context.variables.numbers?.fontSize ?? []
    if (system.length === 0 || node.boundVariables.fontSize || node.fontSize <= 0) return
    const fontSize = node.fontSize
    const match = systemMatch(fontSize, system)
    if ('exact' in match) {
      context.report({
        node,
        message: `Text size ${fontSize}px matches variable "${match.exact.name}"`,
        suggest: `Bind text size to "${match.exact.name}"`,
        data: { fontSize, variableName: match.exact.name },
        fix: bindFix('fontSize', match.exact, false)
      })
      return
    }
    const nearest = match.nearest
    context.report({
      node,
      message: `Text size ${fontSize}px is not in the design system`,
      suggest: nearest ? `Use "${nearest.name}" (${nearest.value}px)` : undefined,
      data: { fontSize, system: 1 },
      suggestions: nearest ? [bindFix('fontSize', nearest, true)] : undefined
    })
  }
})

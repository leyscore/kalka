import { defineRule } from '#core/lint/rule'
import { bindFix, systemMatch } from '#core/lint/system'
import type { LintFix } from '#core/lint/types'
import { isMultipleOf, nearestValue, SPACING_SCALE } from '#core/lint/utils'

export default defineRule({
  meta: {
    id: 'consistent-spacing',
    category: 'layout',
    description: 'Spacing should follow the spacing scale or the design system'
  },
  match: ['FRAME', 'COMPONENT'],
  check(node, context) {
    if (node.layoutMode === 'NONE') return
    const config = context.getConfig() as { base?: number } | undefined
    const base = config?.base ?? 4
    const system = context.variables.numbers?.spacing ?? []
    const valid = (value: number) => SPACING_SCALE.includes(value) || isMultipleOf(value, base)
    const values = [
      ['itemSpacing', node.itemSpacing],
      ['paddingTop', node.paddingTop],
      ['paddingRight', node.paddingRight],
      ['paddingBottom', node.paddingBottom],
      ['paddingLeft', node.paddingLeft]
    ] as const
    for (const [name, value] of values) {
      if (value <= 0) continue
      const label = name === 'itemSpacing' ? 'gap' : name
      // With a design system, spacing is checked against its variables rather than a scale.
      if (system.length > 0) {
        if (node.boundVariables[name]) continue
        const match = systemMatch(value, system)
        if ('exact' in match) {
          context.report({
            node,
            message: `${label} ${value}px matches variable "${match.exact.name}"`,
            suggest: `Bind ${label} to "${match.exact.name}"`,
            data: { property: name, value, variableName: match.exact.name },
            fix: bindFix(name, match.exact, false)
          })
          continue
        }
        const nearest = match.nearest
        context.report({
          node,
          message: `${label} ${value}px is not in the design system`,
          suggest: nearest ? `Use "${nearest.name}" (${nearest.value}px)` : undefined,
          data: { property: name, value, system: 1 },
          suggestions: nearest ? [bindFix(name, nearest, true)] : undefined
        })
        continue
      }
      if (valid(value)) continue
      const step = base > 0 ? base : 1
      const multiples = [Math.floor(value / step) * step, Math.ceil(value / step) * step]
      const suggested = nearestValue(
        value,
        [...SPACING_SCALE, ...multiples].filter((candidate) => candidate > 0)
      )
      const suggestions: LintFix[] | undefined =
        suggested === null ? undefined : [{ kind: 'set', changes: { [name]: suggested } }]
      context.report({
        node,
        message: `${label} ${value}px is not in spacing scale`,
        suggest: `Use a spacing token or a multiple of ${base}px`,
        data: { property: name, value, base },
        suggestions
      })
    }
  }
})

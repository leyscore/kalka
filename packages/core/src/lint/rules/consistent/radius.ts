import { defineRule } from '#core/lint/rule'
import { bindFix, systemMatch } from '#core/lint/system'
import { nearestValue } from '#core/lint/utils'

/** Radii from the scale; the pill radius is offered only for a layer that already reads as one. */
const SCALE = [0, 2, 4, 6, 8, 12, 16, 20, 24, 32]
const PILL_RADIUS = 9999

export default defineRule({
  meta: {
    id: 'consistent-radius',
    category: 'layout',
    description: 'Corner radius should follow the radius scale or the design system'
  },
  match: ['RECTANGLE', 'FRAME', 'COMPONENT', 'INSTANCE'],
  check(node, context) {
    const radius = node.cornerRadius
    if (radius <= 0) return
    const pill = radius >= Math.min(node.width, node.height) / 2
    const system = context.variables.numbers?.radius ?? []
    if (system.length > 0) {
      if (node.boundVariables.cornerRadius) return
      // A pill matches the system's full radius whatever number draws it.
      const match = systemMatch(pill ? PILL_RADIUS : radius, system, (entry) =>
        pill ? entry.value >= PILL_RADIUS || entry.value === radius : entry.value < PILL_RADIUS
      )
      if ('exact' in match) {
        context.report({
          node,
          message: `Corner radius ${radius}px matches variable "${match.exact.name}"`,
          suggest: `Bind corner radius to "${match.exact.name}"`,
          data: { radius, variableName: match.exact.name },
          fix: bindFix('cornerRadius', match.exact, match.exact.value !== radius)
        })
        return
      }
      const nearest = match.nearest
      context.report({
        node,
        message: `Corner radius ${radius}px is not in the design system`,
        suggest: nearest ? `Use "${nearest.name}" (${nearest.value}px)` : undefined,
        data: { radius, system: 1 },
        suggestions: nearest ? [bindFix('cornerRadius', nearest, true)] : undefined
      })
      return
    }
    if (radius === PILL_RADIUS || SCALE.includes(radius)) return
    const suggested = pill ? PILL_RADIUS : nearestValue(radius, SCALE.slice(1))
    context.report({
      node,
      message: `Corner radius ${radius}px is not in scale`,
      suggest: 'Use a radius token or a scale value',
      data: { radius },
      suggestions:
        suggested === null ? undefined : [{ kind: 'set', changes: { cornerRadius: suggested } }]
    })
  }
})

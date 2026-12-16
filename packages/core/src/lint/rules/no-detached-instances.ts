import { defineRule } from '#core/lint/rule'
import { inComponentTree } from '#core/lint/utils'

const PATTERNS = [
  /^(button|btn)/i,
  /^(input|field|text-?field)/i,
  /^(card|modal|dialog)/i,
  /^(icon|avatar|badge)/i,
  /^(nav|menu|tab)/i,
  /^(header|footer|sidebar)/i,
  /^(list|item|row)/i,
  /^(chip|tag|label)/i,
  /^(tooltip|popover|dropdown)/i
]

/**
 * A frame that is a copy of a local component's element, such as a button pasted from the site
 * the component was made from, is reported with a fix that puts an instance in its place. With
 * the `byName` option, frames named like common components are reported too.
 */
export default defineRule({
  meta: {
    id: 'no-detached-instances',
    category: 'components',
    description: 'Copies of a component should be instances, not detached frames'
  },
  match: ['FRAME'],
  check(node, context) {
    if (node.componentId || inComponentTree(node)) return
    const component = node.signature
      ? context.variables.components?.find((entry) => entry.signature === node.signature)
      : undefined
    if (component) {
      context.report({
        node,
        message: `Frame "${node.name}" is a copy of component "${component.name}"`,
        suggest: `Use an instance of "${component.name}"`,
        data: { componentName: component.name },
        suggestions: [
          { kind: 'use-component', componentId: component.id, componentName: component.name }
        ]
      })
      return
    }
    const config = context.getConfig() as { byName?: boolean } | undefined
    if (
      !config?.byName ||
      !PATTERNS.some((p) => p.test(node.name)) ||
      context.getChildren(node).length === 0 ||
      node.layoutMode === 'NONE'
    )
      return
    context.report({
      node,
      message: `Frame "${node.name}" looks like a component but isn't an instance`,
      suggest: 'Use a component instance instead of a detached frame'
    })
  }
})

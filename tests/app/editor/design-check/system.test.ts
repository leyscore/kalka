import { describe, expect, test } from 'bun:test'

import type { LintMessage } from '@kalka/core/lint'
import { useDesignCheckMessages } from '@kalka/vue'

import { issueAction, isSystemIssue, ruleHelp, ruleTitle } from '@/app/editor/design-check/format'
import { toDesignIssues } from '@/app/editor/design-check/issues'

function message(ruleId: string, extra: Partial<LintMessage>): LintMessage {
  return {
    ruleId,
    nodeId: 'card',
    severity: 'info',
    message: ruleId,
    nodeName: 'Card',
    nodePath: ['Card'],
    ...extra
  }
}

describe('design check against a design system', () => {
  const messages = useDesignCheckMessages().value

  test('offers the nearest variable and says which value it sets', () => {
    const [issue] = toDesignIssues(
      [
        message('consistent-spacing', {
          data: { system: 1 },
          suggestions: [
            {
              kind: 'bind-variable',
              path: 'itemSpacing',
              variableId: 'v1',
              variableName: 'Spacing/24',
              value: 24
            }
          ]
        })
      ],
      'page'
    )

    expect(isSystemIssue(issue)).toBe(true)
    expect(issueAction(issue, messages)?.label).toBe('Use Spacing/24 (24 px)')
    expect(ruleHelp('consistent-spacing', messages, true)).toBe(
      messages.ruleConsistentSpacingSystemHelp
    )
  })

  test('offers to replace a copy of a component with an instance', () => {
    const [issue] = toDesignIssues(
      [
        message('no-detached-instances', {
          data: { componentId: 'c1' },
          suggestions: [
            { kind: 'use-component', componentId: 'c1', componentName: 'Button/Primary' }
          ]
        })
      ],
      'page'
    )

    expect(issueAction(issue, messages)).toMatchObject({
      kind: 'use-component',
      label: 'Use component Button/Primary'
    })
    expect(ruleTitle('consistent-font-size', messages)).toBe('Off-system text size')
  })
})

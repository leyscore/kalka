import { describe, expect, test } from 'bun:test'

import { allRules, type LintFix, type LintMessage } from '@kalka/core/lint'
import { useDesignCheckMessages } from '@kalka/vue'

import { issueAction } from '@/app/editor/design-check/fix'
import { issueDetail, issueSwatch, isSystemIssue, ruleText } from '@/app/editor/design-check/rules'

import { finding, issuesOf } from '#tests/helpers/design-issues'

const messages = useDesignCheckMessages().value

function issueWith(ruleId: string, data?: LintMessage['data']) {
  return issuesOf(finding(ruleId, 'card', 'warning', { data, message: 'What the rule says' }))[0]
}

describe('what a rule is called', () => {
  test('every rule of Kalka has a title and a help text', () => {
    const nameless = Object.keys(allRules).filter((id) => ruleText(id, messages).help === null)
    expect(nameless).toEqual([])
  })

  test('the design system of the document gives some rules other words', () => {
    expect(ruleText('consistent-spacing', messages)).toEqual({
      title: messages.ruleConsistentSpacing,
      help: messages.ruleConsistentSpacingHelp
    })
    expect(ruleText('consistent-spacing', messages, true)).toEqual({
      title: messages.ruleConsistentSpacingSystem,
      help: messages.ruleConsistentSpacingSystemHelp
    })
    expect(ruleText('no-groups', messages, true).title).toBe(messages.ruleNoGroups)
  })

  test("a rule of the user's own goes by its id, and its issues by their message", () => {
    expect(ruleText('constructor', messages)).toEqual({ title: 'constructor', help: null })
    expect(issueDetail(issueWith('our-brand'), messages)).toBe('What the rule says')
  })

  test('an issue is of the design system when it names a variable, a component or says so', () => {
    expect(isSystemIssue(issueWith('consistent-spacing', { system: 1 }))).toBe(true)
    expect(isSystemIssue(issueWith('no-hardcoded-colors', { variableName: 'Blue' }))).toBe(true)
    expect(isSystemIssue(issueWith('no-detached-instances', { componentName: 'Tag' }))).toBe(true)
    expect(isSystemIssue(issueWith('consistent-spacing', { system: 0 }))).toBe(false)
  })
})

describe('what sets an issue apart', () => {
  test.each([
    ['color-contrast', { ratio: 2.5 }, '2.5:1'],
    ['touch-target-size', { width: 60, height: 24 }, '60 × 24'],
    ['touch-target-size', { width: 60 }, null],
    ['min-text-size', { fontSize: 9 }, '9 px'],
    ['consistent-radius', { radius: 0 }, '0 px'],
    ['consistent-spacing', { property: 'paddingTop', value: 13 }, 'Top padding 13'],
    ['consistent-spacing', { property: 'width', value: 13 }, null],
    ['no-hardcoded-colors', { variableName: 'Colors/Blue/600' }, 'Blue/600'],
    ['no-hardcoded-colors', { variableName: 'Blue', paint: 'stroke' }, 'Stroke: Blue'],
    ['pixel-perfect', { x: 1.5, height: 20.25 }, 'X 1.5, H 20.25'],
    ['prefer-auto-layout', { children: 4 }, '4 layers'],
    ['broken-image', { source: 'hero.png' }, 'hero.png'],
    ['no-groups', { depth: 2 }, null]
  ])('%s with %j reads %p', (ruleId, data, detail) => {
    expect(issueDetail(issueWith(ruleId, data), messages)).toBe(detail)
  })

  test('its colors, when it is about some', () => {
    const colors = { foreground: '#777777', background: '#888888', color: '#0000ff' }
    expect(issueSwatch(issueWith('color-contrast', colors))).toEqual({
      kind: 'contrast',
      foreground: '#777777',
      background: '#888888'
    })
    expect(issueSwatch(issueWith('no-hardcoded-colors', colors))).toEqual({
      kind: 'color',
      color: '#0000ff'
    })
    expect(issueSwatch(issueWith('min-text-size', colors))).toBeNull()
  })
})

describe('the fix a row offers', () => {
  const variable = (value?: number): LintFix => ({
    kind: 'bind-variable',
    path: 'itemSpacing',
    variableId: 'v1',
    variableName: 'Space/Gap/Large',
    value
  })
  const labelOf = (fix: LintFix) =>
    issueAction(issuesOf(finding('any', 'card', 'info', { suggestions: [fix] }))[0], messages)
      ?.label

  test.each<[LintFix, string]>([
    [variable(), 'Bind to Space/Gap/Large'],
    [variable(24), 'Use Gap/Large (24 px)'],
    [variable(9999), 'Bind to Space/Gap/Large'],
    [
      { kind: 'use-component', componentId: 'c1', componentName: 'Button/Primary' },
      'Use component Button/Primary'
    ],
    [{ kind: 'set', changes: { x: 12 } }, 'Round to whole pixels'],
    [{ kind: 'set', changes: { cornerRadius: 8 } }, 'Change to 8 px'],
    [{ kind: 'set', changes: { cornerRadius: 9999 } }, 'Use full radius'],
    [{ kind: 'convert-to-frame' }, 'Convert to frame'],
    [{ kind: 'delete' }, 'Delete layer']
  ])('%j reads %s', (fix, label) => {
    expect(labelOf(fix)).toBe(label)
  })

  test('is the safe one before a suggestion, and none when the rule has none', () => {
    const [safe, none] = issuesOf(
      finding('any', 'card', 'info', { fix: { kind: 'delete' }, suggestions: [variable()] }),
      finding('any', 'hero')
    )
    expect(issueAction(safe, messages)).toEqual({
      kind: 'delete',
      label: 'Delete layer',
      request: { nodeId: 'card', fix: { kind: 'delete' } }
    })
    expect(issueAction(none, messages)).toBeNull()
  })
})

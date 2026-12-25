import type { useDesignCheckMessages } from '@kalka/vue'

import { Facts, GEOMETRY_LETTERS, shortVariableName } from './facts'
import type { DesignIssue } from './issue'

export type DesignCheckMessages = ReturnType<typeof useDesignCheckMessages>['value']

const SIDES = ['Top', 'Right', 'Bottom', 'Left'] as const

/** The titles of rules: the messages that come with another for help. */
type RuleTitle = {
  [Key in keyof DesignCheckMessages]: `${Key}Help` extends keyof DesignCheckMessages ? Key : never
}[keyof DesignCheckMessages]

export type IssueSwatch =
  | { kind: 'color'; color: string }
  | { kind: 'contrast'; foreground: string; background: string }

/** How a rule and what it finds are shown. */
interface RuleDisplay {
  title: RuleTitle
  /** The title when the design system of the document sets the rule. */
  systemTitle?: RuleTitle
  /** What sets a finding apart from others of the rule. */
  detail?: (facts: Facts, messages: DesignCheckMessages) => string | null
  /** Colors to show next to the text, such as the two of a low contrast. */
  swatch?: (facts: Facts) => IssueSwatch | null
}

/** The message for a space inside auto layout, or null for any other property. */
function spacingMessage(property: string | null) {
  if (property === 'itemSpacing') return 'detailSpacingGap'
  const side = SIDES.find((name) => property === `padding${name}`)
  return side ? (`detailSpacing${side}` as const) : null
}

const fontSize = (facts: Facts) => facts.pixels('fontSize')

const RULES: Readonly<Record<string, RuleDisplay>> = {
  'color-contrast': {
    title: 'ruleColorContrast',
    detail(facts) {
      const ratio = facts.number('ratio')
      return ratio && `${ratio}:1`
    },
    swatch(facts) {
      const foreground = facts.text('foreground')
      const background = facts.text('background')
      return foreground && background ? { kind: 'contrast', foreground, background } : null
    }
  },
  'no-hardcoded-colors': {
    title: 'ruleNoHardcodedColors',
    detail(facts, messages) {
      const name = facts.text('variableName')
      if (!name) return null
      const variable = shortVariableName(name)
      return facts.text('paint') === 'stroke' ? messages.detailStrokeColor({ variable }) : variable
    },
    swatch(facts) {
      const color = facts.text('color')
      return color ? { kind: 'color', color } : null
    }
  },
  'touch-target-size': {
    title: 'ruleTouchTargetSize',
    detail(facts) {
      const width = facts.number('width')
      const height = facts.number('height')
      return width && height && `${width} × ${height}`
    }
  },
  'touch-target-spacing': {
    title: 'ruleTouchTargetSpacing',
    detail: (facts) => facts.pixels('gap')
  },
  'image-description': { title: 'ruleImageDescription' },
  'reading-order': { title: 'ruleReadingOrder', detail: (facts) => facts.text('layer') },
  'consistent-spacing': {
    title: 'ruleConsistentSpacing',
    systemTitle: 'ruleConsistentSpacingSystem',
    detail(facts, messages) {
      const property = facts.text('property')
      const value = facts.number('value')
      const message = spacingMessage(property)
      return value && message ? messages[message]({ value }) : null
    }
  },
  'consistent-radius': {
    title: 'ruleConsistentRadius',
    systemTitle: 'ruleConsistentRadiusSystem',
    detail: (facts) => facts.pixels('radius')
  },
  'no-detached-instances': {
    title: 'ruleNoDetachedInstances',
    systemTitle: 'ruleDetachedCopy',
    detail: (facts) => facts.text('componentName')
  },
  'prefer-auto-layout': {
    title: 'rulePreferAutoLayout',
    detail(facts, messages) {
      const children = facts.count('children')
      return children === null ? null : messages.detailChildren({ children })
    }
  },
  'no-deeply-nested': {
    title: 'ruleNoDeeplyNested',
    detail(facts, messages) {
      const depth = facts.count('depth')
      return depth === null ? null : messages.detailDepth({ depth })
    }
  },
  'pixel-perfect': {
    title: 'rulePixelPerfect',
    detail(facts) {
      const values: string[] = []
      for (const [field, letter] of GEOMETRY_LETTERS) {
        const value = facts.number(field)
        if (value) values.push(`${letter} ${value}`)
      }
      return values.join(', ') || null
    }
  },
  'broken-image': { title: 'ruleBrokenImage', detail: (facts) => facts.text('source') },
  'min-text-size': { title: 'ruleMinTextSize', detail: fontSize },
  'heading-tracking': { title: 'ruleHeadingTracking', detail: fontSize },
  'consistent-font-size': { title: 'ruleConsistentFontSize', detail: fontSize },
  'no-default-names': { title: 'ruleNoDefaultNames' },
  'text-style-required': { title: 'ruleTextStyleRequired' },
  'effect-style-required': { title: 'ruleEffectStyleRequired' },
  'no-hidden-layers': { title: 'ruleNoHiddenLayers' },
  'no-empty-frames': { title: 'ruleNoEmptyFrames' },
  'no-groups': { title: 'ruleNoGroups' },
  'no-mixed-styles': { title: 'ruleNoMixedStyles' },
  'tracked-caps-eyebrow': { title: 'ruleTrackedCapsEyebrow' },
  'button-glow': { title: 'ruleButtonGlow' }
}

function displayOf(ruleId: string): RuleDisplay | undefined {
  return Object.hasOwn(RULES, ruleId) ? RULES[ruleId] : undefined
}

/** Whether an issue was checked against the design system of the document. */
export function isSystemIssue({ data }: DesignIssue): boolean {
  const facts = new Facts(data)
  return (
    facts.count('system') === 1 ||
    facts.text('variableName') !== null ||
    facts.text('componentName') !== null
  )
}

/**
 * The title and the help of a rule. `system` tells that its issues were checked against the
 * design system. A rule that Kalka does not know, such as one of the user's own, goes by its id.
 */
export function ruleText(
  ruleId: string,
  messages: DesignCheckMessages,
  system = false
): { title: string; help: string | null } {
  const display = displayOf(ruleId)
  if (!display) return { title: ruleId, help: null }
  const title = (system && display.systemTitle) || display.title
  return { title: messages[title], help: messages[`${title}Help`] }
}

/** What sets an issue apart from the others of its rule. */
export function issueDetail(issue: DesignIssue, messages: DesignCheckMessages): string | null {
  const display = displayOf(issue.ruleId)
  if (!display) return issue.message
  return display.detail?.(new Facts(issue.data), messages) ?? null
}

export function issueSwatch(issue: DesignIssue): IssueSwatch | null {
  return displayOf(issue.ruleId)?.swatch?.(new Facts(issue.data)) ?? null
}

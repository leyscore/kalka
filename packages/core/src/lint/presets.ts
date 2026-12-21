import { mapValues } from 'es-toolkit/object'

import type { RuleSetting, RuleSettings } from './types'

export interface Preset {
  rules: RuleSettings
}

/**
 * An error or a warning means the layer is likely wrong for people using the design. Tokens to
 * adopt and structure to tidy are information, which interfaces list without marking the canvas.
 * A layer's findings come in this order.
 */
export const recommended: Preset = {
  rules: {
    'no-hardcoded-colors': 'info',
    'no-default-names': 'info',
    'prefer-auto-layout': 'info',
    'consistent-spacing': 'info',
    'consistent-radius': 'info',
    'consistent-font-size': 'info',
    'color-contrast': 'error',
    // The WCAG 2.2 AA size; Strict and Accessibility hold controls to the rule's own, AAA.
    'touch-target-size': { severity: 'warning', options: { minSize: 24 } },
    'text-style-required': 'info',
    'min-text-size': 'warning',
    'no-hidden-layers': 'info',
    'no-deeply-nested': 'info',
    'no-empty-frames': 'info',
    'pixel-perfect': 'info',
    'no-groups': 'info',
    'effect-style-required': 'info',
    'no-mixed-styles': 'info',
    'no-detached-instances': 'info',
    'tracked-caps-eyebrow': 'info',
    'heading-tracking': 'info',
    'broken-image': 'warning',
    'button-glow': 'info'
  }
}

/** Every recommended rule with the severity `pick` gives it, and the rule's own options. */
function everyRule(pick: (ruleId: string) => RuleSetting): RuleSettings {
  return mapValues(recommended.rules, (_setting, ruleId) => pick(ruleId))
}

export const strict: Preset = {
  rules: {
    ...everyRule((ruleId) => (ruleId === 'color-contrast' ? 'error' : 'warning')),
    // A name alone is a weak sign of a detached copy, so only Strict goes by it.
    'no-detached-instances': { severity: 'warning', options: { byName: true } }
  }
}

const ACCESSIBILITY_RULES = new Set(['color-contrast', 'touch-target-size', 'min-text-size'])

export const accessibility: Preset = {
  rules: everyRule((ruleId) => (ACCESSIBILITY_RULES.has(ruleId) ? 'error' : 'off'))
}

export const presets: Record<string, Preset> = { recommended, strict, accessibility }

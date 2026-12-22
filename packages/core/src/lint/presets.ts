import { mapValues } from 'es-toolkit/object'

import { allRules } from './rules'
import type { Rule, RuleSetting, RuleSettings } from './types'

export interface Preset {
  rules: RuleSettings
}

/** Settings for every rule, in the order a layer's findings come in. */
function presetOf(settingFor: (rule: Rule) => RuleSetting): Preset {
  return { rules: mapValues(allRules, settingFor) }
}

/**
 * An error or a warning means the layer is likely wrong for people using the design. Tokens to
 * adopt and structure to tidy are information, which interfaces list without marking the canvas.
 */
export const recommended = presetOf(({ severity, presetOptions }) => ({
  severity,
  options: presetOptions?.recommended
}))

/** Holds a design to every rule, and lets none of them pass as mere information. */
export const strict = presetOf(({ severity, presetOptions }) => ({
  severity: severity === 'error' ? 'error' : 'warning',
  options: presetOptions?.strict
}))

/** Only what keeps people from reading or using a design. */
export const accessibility = presetOf(({ meta }) =>
  meta.category === 'accessibility' ? 'error' : 'off'
)

export const presets: Record<string, Preset> = { recommended, strict, accessibility }

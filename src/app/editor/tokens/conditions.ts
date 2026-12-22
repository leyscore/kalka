/**
 * What turns a mode on, in words a designer picks from. Most choices test one feature of the
 * browser (`PRESETS`); the others leave the mode to an attribute of the page, or to CSS written
 * by hand. Only the CSS is stored, so a condition written elsewhere reads back as its preset.
 */
import { isEqual } from 'es-toolkit/predicate'

import {
  featureConditionCSS,
  parseFeatureCondition,
  type FeatureCondition
} from '@kalka/dom-css/export'

/** The feature each preset tests, in menu order. One without a keyword takes a width in pixels. */
const PRESETS = {
  dark: { rule: 'media', feature: 'prefers-color-scheme', keyword: 'dark' },
  light: { rule: 'media', feature: 'prefers-color-scheme', keyword: 'light' },
  contrast: { rule: 'media', feature: 'prefers-contrast', keyword: 'more' },
  'reduced-motion': { rule: 'media', feature: 'prefers-reduced-motion', keyword: 'reduce' },
  'screen-narrower': { rule: 'media', feature: 'max-width' },
  'screen-wider': { rule: 'media', feature: 'min-width' },
  'container-narrower': { rule: 'container', feature: 'max-width' },
  'container-wider': { rule: 'container', feature: 'min-width' }
} as const satisfies Record<
  string,
  Pick<FeatureCondition, 'rule' | 'feature'> & { keyword?: string }
>

type Presets = typeof PRESETS
type PresetKind = keyof Presets
type KeywordKind = {
  [Kind in PresetKind]: Presets[Kind] extends { keyword: string } ? Kind : never
}[PresetKind]
type WidthKind = Exclude<PresetKind, KeywordKind>

export type ConditionKind = 'manual' | PresetKind | 'custom'

export type ModeCondition =
  | { kind: 'manual' }
  | { kind: KeywordKind }
  | { kind: WidthKind; width: number }
  | { kind: 'custom'; css: string }

const PRESET_KINDS = Object.keys(PRESETS) as PresetKind[]

export const CONDITION_KINDS: readonly ConditionKind[] = ['manual', ...PRESET_KINDS, 'custom']

/** Where a width starts when the mode had none. */
const STARTING_WIDTH = 640

function takesWidth(kind: ConditionKind): kind is WidthKind {
  return kind in PRESETS && !('keyword' in PRESETS[kind as PresetKind])
}

function presetTest(preset: { kind: KeywordKind } | { kind: WidthKind; width: number }) {
  const { rule, feature } = PRESETS[preset.kind]
  const test: FeatureCondition = {
    rule,
    feature,
    value:
      'width' in preset
        ? { type: 'dimension', value: preset.width, unit: 'px' }
        : { type: 'keyword', name: PRESETS[preset.kind].keyword }
  }
  return test
}

/** Reads the CSS a mode stores; what no preset would write stays custom. */
export function parseModeCondition(stored: string | undefined): ModeCondition {
  const css = stored?.trim()
  if (!css) return { kind: 'manual' }
  const tested = parseFeatureCondition(css)
  if (tested) {
    const width = tested.value.type === 'dimension' ? tested.value.value : 0
    for (const kind of PRESET_KINDS) {
      const preset = takesWidth(kind) ? { kind, width } : { kind }
      if (isEqual(presetTest(preset), tested)) return preset
    }
  }
  return { kind: 'custom', css }
}

/** The CSS to store. None leaves the mode to the attribute its collection is switched by. */
export function modeConditionCSS(condition: ModeCondition): string | undefined {
  if (condition.kind === 'manual') return undefined
  if (condition.kind === 'custom') return condition.css.trim() || undefined
  return featureConditionCSS(presetTest(condition))
}

/** Another kind of condition that keeps what still means something: the width, or the CSS. */
export function changeConditionKind(from: ModeCondition, kind: ConditionKind): ModeCondition {
  if (kind === 'custom') return { kind, css: modeConditionCSS(from) ?? '' }
  if (!takesWidth(kind)) return { kind }
  return { kind, width: 'width' in from ? from.width : STARTING_WIDTH }
}

/** Whether the browser alone decides, as it does for any at-rule but never for a selector. */
export function isAutomaticCondition(condition: ModeCondition): boolean {
  return modeConditionCSS(condition)?.startsWith('@') ?? false
}

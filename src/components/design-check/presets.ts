import type { DesignCheckPreset } from '@/app/settings/preferences/store'

/** The message that names each set of rules. */
export const PRESET_NAMES = {
  recommended: 'presetRecommended',
  strict: 'presetStrict',
  accessibility: 'presetAccessibility'
} as const satisfies Record<DesignCheckPreset, string>

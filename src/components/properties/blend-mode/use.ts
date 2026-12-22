import { computed } from 'vue'

import type { BlendMode } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

/** The blend modes in the order menus list them, with the text that names each. */
const NAMES = {
  PASS_THROUGH: 'blendModePassThrough',
  NORMAL: 'blendModeNormal',
  DARKEN: 'blendModeDarken',
  MULTIPLY: 'blendModeMultiply',
  COLOR_BURN: 'blendModeColorBurn',
  LIGHTEN: 'blendModeLighten',
  SCREEN: 'blendModeScreen',
  COLOR_DODGE: 'blendModeColorDodge',
  OVERLAY: 'blendModeOverlay',
  SOFT_LIGHT: 'blendModeSoftLight',
  HARD_LIGHT: 'blendModeHardLight',
  DIFFERENCE: 'blendModeDifference',
  EXCLUSION: 'blendModeExclusion',
  HUE: 'blendModeHue',
  SATURATION: 'blendModeSaturation',
  COLOR: 'blendModeColor',
  LUMINOSITY: 'blendModeLuminosity'
} as const satisfies Record<BlendMode, string>

const MODES = Object.keys(NAMES) as BlendMode[]

/** Blend modes to choose from. Only a layer can pass its own through to what is below it. */
export function useBlendModeOptions({ passThrough = false } = {}) {
  const { panels } = useI18n()
  const offered = passThrough ? MODES : MODES.filter((mode) => mode !== 'PASS_THROUGH')
  return computed(() => offered.map((value) => ({ value, label: panels.value[NAMES[value]] })))
}

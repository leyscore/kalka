import { isEqual } from 'es-toolkit/predicate'
import type { Color as RekaColor } from 'reka-ui'
import { computed, ref, toValue } from 'vue'

import { colorToHexRaw, okhclToRGBA, rgbaToOkHCL } from '@kalka/scene-graph/color'
import type { OkHCLColor } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'

import * as edit from '#vue/controls/color-model/model'
import * as sliders from '#vue/controls/color-model/sliders'
import { readTypedColor } from '#vue/controls/color-model/typed'
import type {
  ColorFieldFormat,
  HSBChannel,
  HSLChannel,
  OkHCLChannel,
  RGBChannel,
  UseColorModelOptions
} from '#vue/controls/color-model/types'

/** The formats the model converts to and from by itself. */
export const BUILT_IN_COLOR_FORMATS = ['hex', 'rgb', 'hsl', 'hsb', 'okhcl'] as const

/**
 * A color read in every format, with an edit for each channel and what its sliders show. Every
 * format is converted when it is first read, so a field that shows hex pays for hex alone. Edits
 * return the new color and report it only when it differs. It needs no editor.
 */
export function useColorModel(options: UseColorModelOptions) {
  const ownFormat = ref(options.defaultFormat ?? 'rgb')
  const format = computed<ColorFieldFormat>(() => toValue(options.format) ?? ownFormat.value)

  const color = computed(() => toValue(options.color))
  const hsl = computed(() => edit.toHSL(color.value))
  const hsb = computed(() => edit.toHSB(color.value))
  const okhcl = computed<OkHCLColor>(() =>
    edit.normalizeOkHCL(toValue(options.okhcl) ?? rgbaToOkHCL(color.value))
  )

  /** Reports an edit, unless the color is the one shown already. */
  function report(next: Color): Color {
    const { r, g, b, a } = color.value
    if (next.r !== r || next.g !== g || next.b !== b || next.a !== a) options.onUpdate?.(next)
    return next
  }

  function setFormat(next: ColorFieldFormat) {
    if (next === format.value) return
    ownFormat.value = next
    options.onFormatChange?.(next)
  }

  /** Takes the color typed in a hex field. Text that is no color leaves the one there is. */
  function updateHex(text: string): Color {
    return report(readTypedColor(text, color.value) ?? color.value)
  }

  function updateOkHCLChannel(channel: OkHCLChannel, value: number): OkHCLColor {
    const current = okhcl.value
    const patch = edit.okhclPatch(channel, value)
    const next = edit.normalizeOkHCL({ ...current, ...patch })
    if (isEqual(next, current)) return current
    if (options.onUpdateOkHCL) options.onUpdateOkHCL(patch)
    else report(okhclToRGBA(next))
    return next
  }

  return {
    color,
    hex: computed(() => colorToHexRaw(color.value)),
    rekaColor: computed<RekaColor>(() => edit.toReka(color.value)),
    rgb: computed(() => edit.toReka(color.value)),
    hsl,
    hsb,
    okhcl,
    sliderPreview: computed(() => sliders.sliderPreviews(hsl.value, hsb.value)),
    sliderGradient: computed(() => sliders.sliderGradients(hsl.value, hsb.value)),
    okhclSliderPreview: computed(() => sliders.okhclSliderPreviews(okhcl.value)),
    okhclSliderGradient: computed(() => sliders.okhclSliderGradients(okhcl.value)),
    format,
    setFormat,
    updateColor: report,
    updateHex,
    updateFromReka: (next: RekaColor) => report(edit.fromReka(next)),
    updateHue: (degrees: number) => report(edit.editHue(color.value, degrees)),
    updateAlpha: (alpha: number) => report(edit.editAlpha(color.value, alpha)),
    updateRGBChannel: (channel: RGBChannel, value: number) =>
      report(edit.editRGB(color.value, channel, value)),
    updateHSLChannel: (channel: HSLChannel, value: number) =>
      report(edit.editHSL(color.value, channel, value)),
    updateHSBChannel: (channel: HSBChannel, value: number) =>
      report(edit.editHSB(color.value, channel, value)),
    updateOkHCLChannel
  }
}

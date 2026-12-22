import type { HSBColor, HSLColor } from 'reka-ui'

import { colorToCSS, okhclToRGBA } from '@kalka/scene-graph/color'
import type { OkHCLColor } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'

import { fromReka } from '#vue/controls/color-model/model'
import type {
  OkHCLSliderGradientModel,
  OkHCLSliderPreviewModel,
  SliderGradientModel,
  SliderPreviewModel
} from '#vue/controls/color-model/types'

/** The end of the chroma slider: past it no display shows a difference. */
const CHROMA_END = 0.4
/** The hue slider's thumb never fades to gray, black or white, where hues look the same. */
const HUE_THUMB = { minChroma: 0.15, lightness: 0.7 }

/** A `style` that runs a track through colors at even steps. */
function track(colors: Color[]): string {
  return `background: linear-gradient(to right, ${colors.map((color) => colorToCSS(color)).join(', ')});`
}

/** The color under each slider's thumb. */
export function sliderPreviews(hsl: HSLColor, hsb: HSBColor): SliderPreviewModel {
  const fromHSL = fromReka(hsl)
  const fromHSB = fromReka(hsb)
  return {
    hue: fromReka({ ...hsb, s: 100, b: 100 }),
    hslSaturation: fromHSL,
    hslLightness: fromHSL,
    hsbSaturation: fromHSB,
    hsbBrightness: fromHSB
  }
}

/** What each slider's track shows: the color as its channel goes from end to end. */
export function sliderGradients(hsl: HSLColor, hsb: HSBColor): SliderGradientModel {
  const alongHSL = (channel: 's' | 'l', stops: number[]) =>
    track(stops.map((stop) => fromReka({ ...hsl, [channel]: stop })))
  const alongHSB = (channel: 's' | 'b', stops: number[]) =>
    track(stops.map((stop) => fromReka({ ...hsb, [channel]: stop })))
  return {
    hslSaturation: alongHSL('s', [0, 100]),
    // Full lightness is white, so the color itself shows halfway.
    hslLightness: alongHSL('l', [0, 50, 100]),
    hsbSaturation: alongHSB('s', [0, 100]),
    hsbBrightness: alongHSB('b', [0, 100])
  }
}

export function okhclSliderPreviews(color: OkHCLColor): OkHCLSliderPreviewModel {
  const shown = okhclToRGBA(color)
  const isBlackOrWhite = color.l <= 0 || color.l >= 1
  return {
    okhclHue: okhclToRGBA({
      ...color,
      c: Math.max(color.c, HUE_THUMB.minChroma),
      l: isBlackOrWhite ? HUE_THUMB.lightness : color.l
    }),
    okhclChroma: shown,
    okhclLightness: shown
  }
}

export function okhclSliderGradients(color: OkHCLColor): OkHCLSliderGradientModel {
  const along = (channel: 'c' | 'l', stops: number[]) =>
    track(stops.map((stop) => okhclToRGBA({ ...color, [channel]: stop })))
  return {
    okhclChroma: along('c', [0, CHROMA_END]),
    okhclLightness: along('l', [0, 0.5, 1])
  }
}

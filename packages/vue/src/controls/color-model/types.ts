import type { MaybeRefOrGetter } from 'vue'

import type { OkHCLColor, RenderColorSpace } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'

import type { Option } from '#vue/shared/options'

export type RGBChannel = 'r' | 'g' | 'b'
export type HSLChannel = 'h' | 's' | 'l'
export type HSBChannel = 'h' | 's' | 'b'
export type OkHCLChannel = keyof OkHCLColor

export type BuiltInColorFormat = 'hex' | 'rgb' | 'hsl' | 'hsb' | 'okhcl'
/** How a picker writes a color: a built-in format, or one of the app's own. */
export type ColorFieldFormat = BuiltInColorFormat | (string & {})

export type ColorFieldOption = Option<ColorFieldFormat>

/** The OkHCL side of a paint: the values it was picked with, kept beside the color shown. */
export interface OkHCLControls {
  okhcl: OkHCLColor | null
  fieldFormat: ColorFieldFormat
  fieldOptions: ColorFieldOption[]
  /** The display the color is previewed for. */
  previewColorSpace?: RenderColorSpace
  /** That display cannot show the color as picked. */
  clipped?: boolean
  setFieldFormat: (format: ColorFieldFormat) => void
  updateOkHCL: (patch: Partial<OkHCLColor>) => void
}

export interface UseColorModelOptions {
  color: MaybeRefOrGetter<Color>
  /** The OkHCL values the color was picked with; read from the color without them. */
  okhcl?: MaybeRefOrGetter<OkHCLColor | null | undefined>
  /** The format shown, for an owner that keeps it; the model keeps its own without it. */
  format?: MaybeRefOrGetter<ColorFieldFormat | undefined>
  defaultFormat?: ColorFieldFormat
  onUpdate?: (color: Color) => void
  /** Takes an OkHCL edit instead of `onUpdate`, for a paint that stores its OkHCL values. */
  onUpdateOkHCL?: (patch: Partial<OkHCLColor>) => void
  onFormatChange?: (format: ColorFieldFormat) => void
}

type HSLOrHSBSlider = 'hslSaturation' | 'hslLightness' | 'hsbSaturation' | 'hsbBrightness'
type OkHCLSlider = 'okhclChroma' | 'okhclLightness'

export type SliderPreviewModel = Record<'hue' | HSLOrHSBSlider, Color>
export type SliderGradientModel = Record<HSLOrHSBSlider, string>
export type OkHCLSliderPreviewModel = Record<'okhclHue' | OkHCLSlider, Color>
export type OkHCLSliderGradientModel = Record<OkHCLSlider, string>

import type { Color } from '../primitives'
import type { DocumentColorSpace } from '../types'
import { normalizeColor } from './normalize'
import { parseCSSColor } from './parse'
import { COLOR_PROFILES, readOkHCL, type OkHCLColor, type RenderColorSpace } from './profile'

export interface ColorPreviewOptions {
  /** The surface's profile: the document's own when it is left out. */
  colorSpace?: RenderColorSpace
  documentColorSpace?: DocumentColorSpace
}

/** A color ready to paint on a surface, in numbers of the surface's profile. */
export interface ResolvedRenderColor {
  color: Color
  cssColor: string
  targetSpace: RenderColorSpace
  /** Whether the surface cannot show the color that was asked for, only one near it. */
  clipped: boolean
}

/**
 * An OkHCL color for a surface. It says how a color looks rather than how much of each primary
 * it takes, so no document profile comes in but to choose the surface.
 */
export function resolveOkHCLForPreview(
  color: OkHCLColor,
  { documentColorSpace = 'srgb', colorSpace = documentColorSpace }: ColorPreviewOptions = {}
): ResolvedRenderColor {
  const surface = COLOR_PROFILES[colorSpace]
  const wanted = readOkHCL(color)
  const shown = surface.fit(wanted)
  return {
    color: shown,
    cssColor: surface.toCSS(shown),
    targetSpace: colorSpace,
    clipped: !surface.holds(wanted)
  }
}

/**
 * A color stored in a document, for a surface. Its numbers only change between two profiles, and
 * can then leave 0 to 1: the surface clamps them as it paints.
 */
export function resolveRGBAForPreview(
  color: Color,
  { documentColorSpace = 'srgb', colorSpace = documentColorSpace }: ColorPreviewOptions = {}
): ResolvedRenderColor {
  const surface = COLOR_PROFILES[colorSpace]
  const stored = normalizeColor(color)
  const isConverted = colorSpace !== documentColorSpace
  const shown = isConverted
    ? surface.convert(COLOR_PROFILES[documentColorSpace].read(stored))
    : stored
  return {
    color: shown,
    cssColor: surface.toCSS(shown),
    targetSpace: colorSpace,
    clipped: isConverted && !surface.holds(surface.read(shown))
  }
}

export function colorToDisplayCSS(color: Color, options?: ColorPreviewOptions): string {
  return resolveRGBAForPreview(color, options).cssColor
}

/**
 * Any CSS color as the nearest one sRGB can show, or null when `input` is no color. A Display P3
 * red loses chroma until it fits, where clamping its numbers would shift its hue.
 */
export function parseDisplayableColor(input: string): Color | null {
  const color = parseCSSColor(input)
  if (!color) return null
  const { srgb } = COLOR_PROFILES
  // Going through OkLCH moves every number a little, so a color that fits already skips it.
  const { r, g, b } = srgb.holds(color) ? srgb.convert(color) : srgb.fit(color)
  return normalizeColor({ r, g, b, a: color.alpha })
}

import type { CanvasKit, BlendMode as SkBlendMode } from 'canvaskit-wasm'

import type { BlendMode } from '@kalka/scene-graph'

/** The modes Skia has under the same name; the rest, such as pass through, blend normally. */
const SKIA_BLENDS = new Map<BlendMode, keyof CanvasKit['BlendMode']>([
  ['MULTIPLY', 'Multiply'],
  ['SCREEN', 'Screen'],
  ['OVERLAY', 'Overlay'],
  ['DARKEN', 'Darken'],
  ['LIGHTEN', 'Lighten'],
  ['COLOR_DODGE', 'ColorDodge'],
  ['COLOR_BURN', 'ColorBurn'],
  ['HARD_LIGHT', 'HardLight'],
  ['SOFT_LIGHT', 'SoftLight'],
  ['DIFFERENCE', 'Difference'],
  ['EXCLUSION', 'Exclusion'],
  ['HUE', 'Hue'],
  ['SATURATION', 'Saturation'],
  ['COLOR', 'Color'],
  ['LUMINOSITY', 'Luminosity']
])

export function skiaBlend(ck: CanvasKit, mode: BlendMode = 'NORMAL'): SkBlendMode {
  return ck.BlendMode[SKIA_BLENDS.get(mode) ?? 'SrcOver'] as SkBlendMode
}

/** Whether a layer has to be drawn on its own before it blends with what lies under it. */
export function blendsAsLayer(mode: BlendMode = 'NORMAL'): boolean {
  return mode !== 'NORMAL' && mode !== 'PASS_THROUGH'
}

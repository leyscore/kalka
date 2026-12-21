import type { CanvasKit, ImageFilter } from 'canvaskit-wasm'

import type { Effect, SceneNode } from '@kalka/scene-graph'

import type { SkiaRenderer } from '#core/canvas/renderer'

import {
  clippedToSource,
  isProgressiveBlur,
  progressiveBlurFilter,
  type MadeFilter
} from './filters'

/** A layer drawn through filters: what they are and how far past the layer they reach. */
export interface LayerFilter extends MadeFilter {
  padding: number
}

/** Pushes pixels about by a noise, inside the layer's own pixels unless it may leave its shape. */
function textureFilter(ck: CanvasKit, texture: Effect): MadeFilter {
  const grain = 1 / (2 * Math.max(0.25, texture.noiseSize ?? 0.5))
  const noise = ck.Shader.MakeFractalNoise(grain, grain, 1, 1, 0, 0)
  const map = ck.ImageFilter.MakeShader(noise)
  noise.delete()
  const { Red, Green } = ck.ColorChannel
  const pushed = ck.ImageFilter.MakeDisplacementMap(Red, Green, texture.radius * 2, map, null)
  const clipped = texture.clipToShape === false ? null : clippedToSource(ck, pushed)
  return {
    filter: clipped ?? pushed,
    release: () => {
      for (const filter of [clipped, pushed, map]) filter?.delete()
    }
  }
}

/**
 * The filter a layer is drawn through for its layer blur and texture, or null when it has
 * neither. The texture comes first and the blur softens it, as the canvas's SVG filters do.
 */
export function layerFilter(r: SkiaRenderer, node: SceneNode): LayerFilter | null {
  const shown = node.effects.filter(({ visible }) => visible)
  const blur = shown.find(({ type }) => type === 'LAYER_BLUR' || type === 'FOREGROUND_BLUR')
  const texture = shown.find(({ type, radius }) => type === 'TEXTURE' && radius > 0)
  const textured = texture ? textureFilter(r.ck, texture) : null
  const texturePadding = texture?.radius ?? 0
  if (!blur) return textured && { ...textured, padding: texturePadding }

  const radius = Math.max(blur.radius, blur.startRadius ?? 0)
  const progressive = isProgressiveBlur(blur, node)
    ? progressiveBlurFilter(r, blur, node.width, node.height)
    : null
  const blurred: ImageFilter | null = progressive?.filter ?? r.filters.blur(radius / 2)
  const both =
    textured && blurred ? r.ck.ImageFilter.MakeCompose(blurred, textured.filter) : null
  const filter = both ?? blurred ?? textured?.filter
  if (!filter) return null
  return {
    filter,
    padding: texturePadding + radius * 2,
    release: () => {
      both?.delete()
      progressive?.release()
      textured?.release()
    }
  }
}

import type { BlendMode, BlurType, Effect, NoiseType } from '@kalka/scene-graph'
import { TRANSPARENT } from '@kalka/scene-graph/constants'
import type { Vector } from '@kalka/scene-graph/primitives'

import { readColor, type ColorInput } from './color'

export type EffectColor = ColorInput

interface EffectOptions {
  visible?: boolean
}

/** How far a shadow falls: by `offset`, which wins over the shorthands `x` and `y`. */
type ShadowOffset = Partial<Vector> & { offset?: Vector }

export interface ShadowEffectOptions extends EffectOptions, ShadowOffset {
  spread?: number
  radius?: number
  color?: EffectColor
  blendMode?: BlendMode
  showShadowBehindNode?: boolean
}

export interface BlurEffectOptions extends EffectOptions {
  radius?: number
  /** `PROGRESSIVE` grows from `startRadius` at `startOffset` to `radius` at `endOffset`. */
  blurType?: BlurType
  startRadius?: number
  startOffset?: Vector
  endOffset?: Vector
}

export interface NoiseEffectOptions extends EffectOptions {
  noiseType?: NoiseType
  color?: EffectColor
  secondaryColor?: EffectColor
  opacity?: number
  noiseSize?: number
  density?: number
  blendMode?: BlendMode
}

export interface TextureEffectOptions extends EffectOptions {
  noiseSize?: number
  radius?: number
  clipToShape?: boolean
}

export interface GlassEffectOptions extends EffectOptions {
  radius?: number
  refraction?: number
  depth?: number
  lightAngle?: number
  lightIntensity?: number
  dispersion?: number
}

const SOFT_BLACK = 'rgba(0, 0, 0, 0.25)'
const DEFAULT_SOFTNESS = 8

/** An effect that draws nothing yet, for a helper to fill in the fields its type uses. */
function effect(type: Effect['type'], visible: boolean | undefined): Effect {
  const color = { ...TRANSPARENT }
  return { type, color, offset: { x: 0, y: 0 }, radius: 0, spread: 0, visible: visible ?? true }
}

const shadow =
  (type: Effect['type']) =>
  (options: ShadowEffectOptions = {}): Effect => {
    const { x, y, blendMode, showShadowBehindNode } = options
    return {
      ...effect(type, options.visible),
      color: readColor(options.color ?? SOFT_BLACK),
      offset: options.offset ?? { x: x ?? 0, y: y ?? 4 },
      radius: options.radius ?? DEFAULT_SOFTNESS,
      spread: options.spread ?? 0,
      blendMode,
      showShadowBehindNode
    }
  }

const blur =
  (type: Effect['type']) =>
  (amount: number | BlurEffectOptions = {}): Effect => {
    const options = typeof amount === 'number' ? { radius: amount } : amount
    const even: Effect = {
      ...effect(type, options.visible),
      radius: options.radius ?? DEFAULT_SOFTNESS
    }
    if (options.blurType !== 'PROGRESSIVE') return even
    // Sharp at the top edge and blurred at the bottom, unless it says otherwise.
    const { startRadius, startOffset, endOffset } = options
    return {
      ...even,
      blurType: options.blurType,
      startRadius: startRadius ?? 0,
      startOffset: startOffset ?? { x: 0.5, y: 0 },
      endOffset: endOffset ?? { x: 0.5, y: 1 }
    }
  }

export const dropShadow = shadow('DROP_SHADOW')
export const innerShadow = shadow('INNER_SHADOW')
export const layerBlur = blur('LAYER_BLUR')
export const backgroundBlur = blur('BACKGROUND_BLUR')
export const foregroundBlur = blur('FOREGROUND_BLUR')

/** Grain in one color, in two (`DUOTONE`), or in many at `opacity` (`MULTITONE`). */
export function noise(options: NoiseEffectOptions = {}): Effect {
  const { noiseType, secondaryColor, blendMode } = options
  const grain: Effect = {
    ...effect('NOISE', options.visible),
    color: readColor(options.color ?? SOFT_BLACK),
    noiseType: noiseType ?? 'MONOTONE',
    noiseSize: options.noiseSize ?? 0.5,
    density: options.density ?? 0.5,
    blendMode
  }
  if (noiseType === 'DUOTONE') grain.secondaryColor = readColor(secondaryColor ?? '#fff')
  else if (noiseType === 'MULTITONE') grain.opacity = options.opacity ?? 1
  return grain
}

/** Moves the layer's pixels around by at most `radius`. */
export function texture(options: TextureEffectOptions = {}): Effect {
  const { radius, noiseSize, clipToShape, visible } = options
  return {
    ...effect('TEXTURE', visible),
    radius: radius ?? 4,
    noiseSize: noiseSize ?? 0.5,
    clipToShape: clipToShape ?? true
  }
}

/** Refracts what is behind the layer at its edges, frosts it, and lights it from an angle. */
export function glass(options: GlassEffectOptions = {}): Effect {
  const { radius, refraction, depth, lightAngle, lightIntensity, dispersion, visible } = options
  return {
    ...effect('GLASS', visible),
    radius: radius ?? 4,
    refraction: refraction ?? 0.8,
    depth: depth ?? 20,
    lightAngle: lightAngle ?? -45,
    lightIntensity: lightIntensity ?? 0.8,
    dispersion: dispersion ?? 0.5
  }
}

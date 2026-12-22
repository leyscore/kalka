import type { Color, Vector } from '../primitives'
import type { BlendMode, NoiseType } from './paint'

/** A blur's falloff: the same everywhere, or growing across the layer. */
export type BlurType = 'NORMAL' | 'PROGRESSIVE'

/** A progressive blur goes from `startRadius` at `startOffset` to `radius` at `endOffset`. */
interface BlurRamp {
  blurType: BlurType
  startRadius: number
  /** In the layer's unit box, as `endOffset`. */
  startOffset: Vector
  endOffset: Vector
}

interface Grain {
  noiseType: NoiseType
  /** A noise's or texture's grain size in pixels. */
  noiseSize: number
  /** How much of the layer a noise covers, 0 to 1. */
  density: number
  /** A duotone noise's second color. */
  secondaryColor: Color
  /** A multitone noise's opacity, 0 to 1. */
  opacity: number
  /** A texture keeps to the layer's shape. */
  clipToShape: boolean
}

interface Glass {
  /** From 0 to 1, as `lightIntensity` and `dispersion`. */
  refraction: number
  /** In pixels. */
  depth: number
  /** In degrees. */
  lightAngle: number
  lightIntensity: number
  dispersion: number
  /**
   * A glass's bevel and reflection distance as `.fig` files keep them, which Figma's plugin API
   * does not expose; kept so a file round-trips.
   */
  bevelSize: number
  reflectionDistance: number
}

/**
 * A layer effect, with Figma's plugin API names. `radius` is a shadow's or blur's blur, a
 * texture's spread and a glass's frost; `color` a shadow's or a noise's color.
 */
export interface Effect extends Partial<BlurRamp & Grain & Glass> {
  type:
    | `${'DROP' | 'INNER'}_SHADOW`
    | `${'LAYER' | 'BACKGROUND' | 'FOREGROUND'}_BLUR`
    | 'NOISE'
    | 'TEXTURE'
    | 'GLASS'
  visible: boolean
  color: Color
  radius: number
  offset: Vector
  spread: number
  blendMode?: BlendMode
  /** A drop shadow is drawn under a see-through layer too. */
  showShadowBehindNode?: boolean
}

import type { Color, GUID, Matrix, Optional, Vector } from '../types'
import type { VariableAliasData } from './variables'

export interface ImageSource {
  /** The SHA-1 the image is stored under, as bytes or in hexadecimal. */
  hash: string | Uint8Array
  name?: string
  dataBlob?: number
}

/** An image paint's adjustments (`PaintFilterMessage`); `vibrance` is the panel's saturation. */
export type PaintFilter = Optional<
  number,
  | 'brightness'
  | 'contrast'
  | 'detail'
  | 'exposure'
  | 'highlights'
  | 'shadows'
  | 'temperature'
  | 'tint'
  | 'vibrance'
  | 'vignette'
>

type GradientType = `GRADIENT_${'LINEAR' | 'RADIAL' | 'ANGULAR' | 'DIAMOND'}`

export interface Paint
  extends
    Optional<number, 'opacity' | 'scale' | 'spacing' | 'density'>,
    Optional<
      string,
      | 'altText'
      | 'blendMode'
      | 'horizontalAlignment'
      | 'imageScaleMode'
      | 'noiseType'
      | 'patternTileType'
      | 'verticalAlignment'
    >,
    Optional<ImageSource, 'image' | 'imageThumbnail' | 'animatedImage'>,
    Optional<Vector, 'noiseSize' | 'patternSpacing'>,
    Optional<GUID, 'id' | 'sourceNodeId'> {
  type: 'SOLID' | GradientType | 'IMAGE' | 'VIDEO' | 'PATTERN' | 'NOISE' | 'CUSTOM'
  visible?: boolean
  color?: Color
  colorVar?: VariableAliasData
  stops?: Array<{ position: number; color: Color }>
  transform?: Matrix
  /** A video paint's clip; `image` holds the poster frame Figma draws. */
  video?: ImageSource
  paintFilter?: PaintFilter
  /** The older container for image adjustments, without contrast. */
  filterColorAdjust?: PaintFilter
  customEffectId?: Optional<GUID, 'guid'>
}

type ShadowType = `${'DROP' | 'INNER'}_SHADOW`
type BlurType = `${'LAYER' | 'BACKGROUND' | 'FOREGROUND'}_BLUR`

export interface Effect
  extends
    Optional<
      number,
      | 'bevelSize'
      | 'chromaticAberration'
      | 'density'
      | 'opacity'
      | 'radius'
      | 'reflectionDistance'
      | 'refractionIntensity'
      | 'refractionRadius'
      | 'seed'
      | 'specularAngle'
      | 'specularIntensity'
      | 'spread'
      | 'startRadius'
    >,
    Optional<boolean, 'clipToShape' | 'showShadowBehindNode' | 'visible'>,
    Optional<string, 'blendMode' | 'noiseType'>,
    Optional<Color, 'color' | 'secondaryColor'>,
    Optional<Vector, 'endOffset' | 'noiseSize' | 'offset' | 'startOffset'>,
    Optional<VariableAliasData, 'colorVar' | 'radiusVar' | 'spreadVar' | 'xVar' | 'yVar'> {
  /** `GRAIN` is the panel's texture; `REPEAT`, `SYMMETRY` and `CUSTOM` have no scene effect. */
  type: ShadowType | BlurType | 'NOISE' | 'GRAIN' | 'GLASS' | 'REPEAT' | 'SYMMETRY' | 'CUSTOM'
  blurOpType?: 'NORMAL' | 'PROGRESSIVE'
}

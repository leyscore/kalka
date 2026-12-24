import type { Color, Matrix, Vector } from '../primitives'

export type FillType =
  | 'SOLID'
  | `GRADIENT_${'LINEAR' | 'RADIAL' | 'ANGULAR' | 'DIAMOND'}`
  | 'IMAGE'
  | 'VIDEO'
  | 'PATTERN'
  | 'NOISE'
  | 'CUSTOM'

/** Figma's blend modes, by what they do to the color underneath. */
export type BlendMode =
  | 'PASS_THROUGH'
  | 'NORMAL'
  | DarkeningMode
  | LighteningMode
  | ContrastMode
  | 'DIFFERENCE'
  | 'EXCLUSION'
  | ComponentMode
type DarkeningMode = 'DARKEN' | 'MULTIPLY' | 'COLOR_BURN'
type LighteningMode = 'LIGHTEN' | 'SCREEN' | 'COLOR_DODGE'
type ContrastMode = 'OVERLAY' | 'SOFT_LIGHT' | 'HARD_LIGHT'
type ComponentMode = 'HUE' | 'SATURATION' | 'COLOR' | 'LUMINOSITY'

export type ImageScaleMode = 'FILL' | 'FIT' | 'CROP' | 'TILE'
export type NoiseType = 'MULTITONE' | 'MONOTONE' | 'DUOTONE'
export type PatternTileType = 'RECTANGULAR' | `${'HORIZONTAL' | 'VERTICAL'}_HEXAGONAL`
export type PatternAlignment = 'START' | 'CENTER' | 'END'

export interface GradientStop {
  position: number
  color: Color
}

/** From the layer's unit box to the space the gradient or the image is drawn in. */
export type GradientTransform = Matrix

/** Figma's image adjustments, in the order its panel lists them. */
export const IMAGE_FILTER_KEYS = [
  'exposure',
  'contrast',
  'saturation',
  'temperature',
  'tint',
  'highlights',
  'shadows'
] as const
export type ImageFilterKey = (typeof IMAGE_FILTER_KEYS)[number]

/**
 * An image paint's adjustments, as Figma's plugin API names them (`ImageFilters`): each from -1
 * to 1, 0 leaving the image as it is. A positive tint goes towards magenta, as in `.fig` files.
 */
export type ImageFilters = Partial<Record<ImageFilterKey, number>>

/** What a gradient does past its ends: keep their colors, start over, or go back and forth. */
export type GradientSpread = 'PAD' | 'REPEAT' | 'REFLECT'

/** The circle a radial gradient starts from, in gradient space; its center and no size by default. */
export interface GradientFocus extends Vector {
  radius: number
}

interface GradientPaint {
  gradientStops: GradientStop[]
  gradientTransform: GradientTransform
  /** Only on a gradient of an SVG in a page, since Figma has neither this nor the next. */
  gradientSpread: GradientSpread
  gradientFocus: GradientFocus
}

interface PicturePaint {
  /** An image paint's image, or a video paint's poster frame, which is what Figma draws. */
  imageHash: string
  /** A video paint's clip. */
  videoHash: string
  imageScaleMode: ImageScaleMode
  imageTransform: GradientTransform
  filters: ImageFilters
}

/** Copies of another layer, laid side by side. */
interface PatternPaint {
  sourceNodeId: string
  /** The id of the `<pattern>` that draws the tile instead of a layer, in an SVG of a page. */
  patternElement: string
  patternTileType: PatternTileType
  patternSpacing: Vector
  spacing: number
  /** Also the size of a tiled image. */
  scale: number
  horizontalAlignment: PatternAlignment
  verticalAlignment: PatternAlignment
}

interface GeneratedPaint {
  noiseType: NoiseType
  noiseSize: Vector
  density: number
  customEffectId: string
}

/** A paint of any type: `type` tells which of the optional parts it reads. */
export interface Fill extends Partial<
  GradientPaint & PicturePaint & PatternPaint & GeneratedPaint
> {
  type: FillType
  visible: boolean
  opacity: number
  blendMode?: BlendMode
  /** What a solid paint draws, and what stands for the others where only a color fits. */
  color: Color
}

/** Whether a paint draws an image: an image paint, or a video paint through its poster frame. */
export function drawsImage(paint: Pick<Fill, 'type' | 'imageHash'>): boolean {
  return paint.type === 'IMAGE' || (paint.type === 'VIDEO' && paint.imageHash !== undefined)
}

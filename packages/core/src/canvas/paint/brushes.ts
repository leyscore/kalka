import type {
  CanvasKit,
  ColorFilter,
  ImageFilter,
  MaskFilter,
  Paint,
  Shader,
  BlendMode as SkBlendMode
} from 'canvaskit-wasm'

import type { Color } from '@kalka/scene-graph/primitives'

export const INK: Color = { r: 0, g: 0, b: 0, a: 1 }

/** A color as Skia takes it, with `alpha` in place of its own when given. */
export function skiaColor(ck: CanvasKit, { r, g, b, a }: Color, alpha = a): Float32Array {
  return ck.Color4f(r, g, b, alpha)
}

/** What a paint draws with: its shader, or its color without one. */
export interface Coat {
  color: Color
  shader: Shader | null
}

export interface LayerStyle {
  opacity?: number
  blend?: SkBlendMode
  filter?: ImageFilter | null
  tint?: ColorFilter | null
}

export interface ShadeStyle {
  color: Color
  mask?: MaskFilter | null
  filter?: ImageFilter | null
  blend?: SkBlendMode
}

/**
 * The renderer's four paints. `fill` and `stroke` rest without a shader and blended normally:
 * whoever loads one empties it again. `shade` and `layer` are set whole before every use, so
 * nothing one effect set reaches the next.
 */
export class Brushes {
  readonly fill: Paint
  readonly stroke: Paint
  private readonly shade: Paint
  private readonly layer: Paint

  constructor(private readonly ck: CanvasKit) {
    this.fill = new ck.Paint()
    this.stroke = new ck.Paint()
    this.shade = new ck.Paint()
    this.layer = new ck.Paint()
    for (const paint of [this.fill, this.stroke, this.shade]) paint.setAntiAlias(true)
    this.stroke.setStyle(ck.PaintStyle.Stroke)
  }

  /** Puts `coat` on the fill brush until `empty`, and frees its shader. */
  load({ color, shader }: Coat, opacity: number, blend = this.ck.BlendMode.SrcOver): void {
    this.fill.setColor(skiaColor(this.ck, color, opacity))
    this.fill.setBlendMode(blend)
    this.fill.setShader(shader)
    shader?.delete()
  }

  /** Puts a stroke's shader on both brushes, since outlines and arrow heads are filled shapes. */
  loadShader(shader: Shader | null): void {
    this.fill.setShader(shader)
    this.stroke.setShader(shader)
    shader?.delete()
  }

  empty(): void {
    this.loadShader(null)
    this.fill.setBlendMode(this.ck.BlendMode.SrcOver)
  }

  /** The paint for shadows, grids and other flat shapes. */
  shadeWith({ color, mask = null, filter = null, blend }: ShadeStyle): Paint {
    this.shade.setColor(skiaColor(this.ck, color))
    this.shade.setMaskFilter(mask)
    this.shade.setImageFilter(filter)
    this.shade.setBlendMode(blend ?? this.ck.BlendMode.SrcOver)
    return this.shade
  }

  /** The paint a canvas layer is composited with. */
  layerWith({ opacity = 1, blend, filter = null, tint = null }: LayerStyle = {}): Paint {
    this.layer.setAlphaf(opacity)
    this.layer.setBlendMode(blend ?? this.ck.BlendMode.SrcOver)
    this.layer.setImageFilter(filter)
    this.layer.setColorFilter(tint)
    return this.layer
  }

  delete(): void {
    for (const paint of [this.fill, this.stroke, this.shade, this.layer]) paint.delete()
  }
}

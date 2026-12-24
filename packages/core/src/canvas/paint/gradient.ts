import type { CanvasKit, RuntimeEffect, Shader } from 'canvaskit-wasm'

import type { Fill } from '@kalka/scene-graph'
import { invertGradientTransform } from '@kalka/scene-graph/gradient'
import type { Color, Size } from '@kalka/scene-graph/primitives'

import { skiaColor } from './brushes'

/**
 * Skia has no diamond gradient. This one looks its color up in a plain linear ramp, so stops are
 * interpolated and color managed the way they are in every other gradient.
 */
const DIAMOND = `
uniform shader stops;
half4 main(float2 at) {
  float2 away = abs(at - 0.5);
  return stops.eval(float2((away.x + away.y) * 2.0, 0.0));
}
`

type GradientPaint = Pick<
  Fill,
  'type' | 'gradientStops' | 'gradientTransform' | 'gradientSpread' | 'gradientFocus'
>

export function drawsGradient(paint: GradientPaint): boolean {
  return paint.type.startsWith('GRADIENT') && !!paint.gradientStops && !!paint.gradientTransform
}

/** Makes gradient shaders, keeping the diamond's compiled program between them. */
export class Gradients {
  private diamond: RuntimeEffect | null = null

  constructor(private readonly ck: CanvasKit) {}

  /**
   * A gradient over a layer of `size`. Every kind is drawn in the unit square Figma describes it
   * in and carried to the layer by the inverse of its transform, so a stretched layer stretches
   * its bands too. `resolve` gives each stop its final color.
   */
  shader(
    {
      type,
      gradientStops,
      gradientTransform,
      gradientSpread = 'PAD',
      gradientFocus
    }: GradientPaint,
    { width, height }: Size,
    resolve: (color: Color, stop: number) => Color
  ): Shader | null {
    if (!gradientStops || !gradientTransform) return null
    const { Shader: shaders, TileMode } = this.ck
    const colors = gradientStops.map(({ color }, stop) => skiaColor(this.ck, resolve(color, stop)))
    const at = gradientStops.map(({ position }) => position)
    const unit = invertGradientTransform(gradientTransform)
    const across = [unit.m00, unit.m01, unit.m02].map((value) => value * width)
    const down = [unit.m10, unit.m11, unit.m12].map((value) => value * height)
    const toLayer = [...across, ...down, 0, 0, 1]
    const edge = TileMode.Clamp
    const spread = { PAD: edge, REPEAT: TileMode.Repeat, REFLECT: TileMode.Mirror }[gradientSpread]
    const { x, y, radius } = gradientFocus ?? { x: 0.5, y: 0.5, radius: 0 }
    switch (type) {
      case 'GRADIENT_LINEAR':
        return shaders.MakeLinearGradient([0, 0.5], [1, 0.5], colors, at, spread, toLayer)
      case 'GRADIENT_RADIAL':
        return gradientFocus
          ? shaders.MakeTwoPointConicalGradient(
              [x, y],
              radius,
              [0.5, 0.5],
              0.5,
              colors,
              at,
              spread,
              toLayer
            )
          : shaders.MakeRadialGradient([0.5, 0.5], 0.5, colors, at, spread, toLayer)
      case 'GRADIENT_ANGULAR':
        return shaders.MakeSweepGradient(0.5, 0.5, colors, at, edge, toLayer)
      case 'GRADIENT_DIAMOND': {
        const stops = shaders.MakeLinearGradient([0, 0], [1, 0], colors, at, edge)
        const shader = this.diamondEffect().makeShaderWithChildren([], [stops], toLayer)
        stops.delete()
        return shader
      }
      default:
        return null
    }
  }

  delete(): void {
    this.diamond?.delete()
    this.diamond = null
  }

  private diamondEffect(): RuntimeEffect {
    if (this.diamond) return this.diamond
    const problems: string[] = []
    this.diamond = this.ck.RuntimeEffect.Make(DIAMOND, (problem) => problems.push(problem))
    if (!this.diamond)
      throw new Error(`The diamond gradient does not compile: ${problems.join(', ')}`)
    return this.diamond
  }
}

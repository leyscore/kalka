import type { Canvas } from 'canvaskit-wasm'

import type { Effect, SceneNode } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

import { skiaBlend } from '#core/canvas/paint/blend'
import { skiaColor } from '#core/canvas/paint/brushes'
import type { SkiaRenderer } from '#core/canvas/renderer'
import { boxShape, clipToShape, withShape } from '#core/canvas/shape'

/** Large layers get bigger grains rather than more of them. */
const MAX_GRAINS = 12_000

const WHITE: Color = { r: 1, g: 1, b: 1, a: 1 }

/** A number from 0 to 1 that is always the same for `seed`, so exports repeat exactly. */
function scatter(seed: number): number {
  const wave = Math.sin(seed * 12.9898) * 43758.5453
  return wave - Math.floor(wave)
}

/** A grain's color: the noise's, every other one its second for duotone, any hue for multitone. */
function grainColor(noise: Effect, grain: number): Color {
  if (noise.noiseType === 'DUOTONE' && scatter(grain + 0.5) < 0.5)
    return noise.secondaryColor ?? WHITE
  if (noise.noiseType !== 'MULTITONE') return noise.color
  const [r, g, b] = [0.1, 0.2, 0.3].map((channel) => scatter(grain + channel))
  return { r, g, b, a: noise.opacity ?? 1 }
}

/** Grains of the noise's size, over the share of the layer its density sets. */
export function drawNoise(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  noise: Effect
): void {
  const { ck } = r
  const { width, height } = node
  const density = Math.min(1, Math.max(0, noise.density ?? 0.5))
  const finest = Math.ceil(Math.sqrt((width * height) / MAX_GRAINS))
  const size = Math.max(1, finest, (noise.noiseSize ?? 0.5) * 2)
  const paint = new ck.Paint()
  paint.setAntiAlias(false)
  paint.setBlendMode(skiaBlend(ck, noise.blendMode))
  canvas.save()
  withShape(boxShape(ck, node), (box) => clipToShape(ck, canvas, box))
  for (let top = 0; top < height; top += size) {
    for (let left = 0; left < width; left += size) {
      const grain = (left + 1) * 73856093 + (top + 1) * 19349663
      if (scatter(grain) > density) continue
      paint.setColor(skiaColor(ck, grainColor(noise, grain)))
      const [right, bottom] = [Math.min(width, left + size), Math.min(height, top + size)]
      canvas.drawRect(ck.LTRBRect(left, top, right, bottom), paint)
    }
  }
  canvas.restore()
  paint.delete()
}

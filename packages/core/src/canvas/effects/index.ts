import type { Canvas, ImageFilter } from 'canvaskit-wasm'

import type { Effect, SceneGraph, SceneNode } from '@kalka/scene-graph'
import { glassHighlights } from '@kalka/scene-graph/css-model'

import type { SkiaRenderer } from '#core/canvas/renderer'
import { boxShape, clipToShape, withShape } from '#core/canvas/shape'

import { glassRefractionFilter, isProgressiveBlur, progressiveBlurFilter } from './filters'
import { drawNoise } from './noise'
import { drawDropShadow, drawInnerShadow, type Caster } from './shadows'

/**
 * The child whose shape a layer's shadows take, as a frame that draws nothing itself casts the
 * shadow of its first layer; null when it draws something or has nothing to show.
 */
export function shadowChild(node: SceneNode, graph: SceneGraph): SceneNode | null {
  if ([...node.fills, ...node.strokes].some(({ visible }) => visible)) return null
  const [first] = node.childIds
  const child = first ? graph.getNode(first) : undefined
  return child?.visible ? child : null
}

/** Draws what lies behind a layer again inside its box, through `filter`. */
function drawBackdrop(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  filter: ImageFilter | null
): void {
  const box = r.ck.LTRBRect(0, 0, node.width, node.height)
  canvas.save()
  withShape(boxShape(r.ck, node), (shape) => clipToShape(r.ck, canvas, shape))
  canvas.saveLayer(undefined, box, filter, undefined, r.ck.TileMode.Clamp)
  canvas.restore()
  canvas.restore()
}

function drawBackgroundBlur(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  blur: Effect
): void {
  if (!isProgressiveBlur(blur, node)) {
    // A layer too thin for a ramp takes the average of a progressive blur's two ends.
    const progressive = blur.blurType === 'PROGRESSIVE'
    const radius = progressive ? (blur.radius + (blur.startRadius ?? 0)) / 2 : blur.radius
    drawBackdrop(r, canvas, node, r.filters.blur(radius / 2))
    return
  }
  const { filter, release } = progressiveBlurFilter(r, blur, node.width, node.height)
  drawBackdrop(r, canvas, node, filter)
  release()
}

/** What lies behind a glass, bent at its edges and then frosted by its radius. */
function drawGlass(r: SkiaRenderer, canvas: Canvas, node: SceneNode, glass: Effect): void {
  const bent = glassRefractionFilter(r, glass, node.width, node.height)
  const frost = glass.radius > 0 ? r.filters.blur(glass.radius / 2) : null
  const both = bent && frost ? r.ck.ImageFilter.MakeCompose(frost, bent.filter) : null
  const filter = both ?? bent?.filter ?? frost
  if (filter) drawBackdrop(r, canvas, node, filter)
  both?.delete()
  bent?.release()
}

/** Draws the effects under a layer: drop shadows, and what shows through it. */
export function drawEffectsBehind(r: SkiaRenderer, canvas: Canvas, caster: Caster): void {
  const { node } = caster
  for (const effect of node.effects) {
    if (!effect.visible) continue
    if (effect.type === 'DROP_SHADOW') drawDropShadow(r, canvas, caster, effect)
    else if (effect.type === 'BACKGROUND_BLUR') drawBackgroundBlur(r, canvas, node, effect)
    else if (effect.type === 'GLASS') drawGlass(r, canvas, node, effect)
  }
}

/** Draws the effects over a layer: noise, inner shadows, and a glass's lit rim, which is some. */
export function drawEffectsInFront(r: SkiaRenderer, canvas: Canvas, caster: Caster): void {
  for (const effect of caster.node.effects) {
    if (!effect.visible) continue
    if (effect.type === 'NOISE') drawNoise(r, canvas, caster.node, effect)
    else if (effect.type === 'INNER_SHADOW') drawInnerShadow(r, canvas, caster, effect)
    else if (effect.type === 'GLASS')
      for (const rim of glassHighlights(effect)) drawInnerShadow(r, canvas, caster, rim)
  }
}

/** How far past a layer its effects may draw. */
export function effectReach({ effects }: SceneNode): number {
  const reaches = effects
    .filter(({ visible }) => visible)
    .map(({ radius, spread, offset }) => {
      return radius + spread + Math.max(Math.abs(offset.x), Math.abs(offset.y))
    })
  return Math.max(0, ...reaches)
}

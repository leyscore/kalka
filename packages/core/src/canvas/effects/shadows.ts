import type { Canvas, Paint, Path } from 'canvaskit-wasm'

import type { Effect, SceneNode } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

import { skiaBlend } from '#core/canvas/paint/blend'
import { skiaColor } from '#core/canvas/paint/brushes'
import type { SkiaRenderer } from '#core/canvas/renderer'
import {
  bodyPath,
  boxShape,
  clipToShape,
  drawShape,
  isPathShaped,
  shapePath,
  spreadPath,
  withShape
} from '#core/canvas/shape'
import { renderText } from '#core/canvas/text/draw'
import { BLACK } from '#core/constants'
import { nodeOrientationMatrix } from '#core/geometry'

/** Which layer an effect's shadow follows: its own, or its first child's when it draws nothing. */
interface Caster {
  /** The layer the effect is on. */
  node: SceneNode
  /** The layer whose shape the shadow takes. */
  shape: SceneNode
}

/** A caster on the canvas its effects are being drawn on. */
export interface CasterOnCanvas extends Caster {
  r: SkiaRenderer
  canvas: Canvas
}

/** One shadow being drawn. */
interface Shade extends CasterOnCanvas {
  effect: Effect
}

/** Moves the canvas from the effect's layer to the caster's shape, `offset` away from it. */
function enterCaster({ canvas, node, shape }: Shade, offset: Vector): void {
  if (shape === node) canvas.translate(offset.x, offset.y)
  else {
    canvas.translate(shape.x + offset.x, shape.y + offset.y)
    canvas.concat(nodeOrientationMatrix(shape))
  }
}

/** The effect's offset seen from inside a child that is turned or flipped. */
function offsetInside({ node, shape, effect }: Shade): Vector {
  const { x, y } = effect.offset
  if (shape === node) return { x, y }
  const turn = (-shape.rotation * Math.PI) / 180
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
  const turned = { x: x * cos - y * sin, y: x * sin + y * cos }
  return { x: shape.flipX ? -turned.x : turned.x, y: shape.flipY ? -turned.y : turned.y }
}

/** Room for a layer's shadow as well as the layer: a blur reaches twice its radius. */
function shadowBounds({ r, shape: { width, height }, effect }: Shade) {
  const { x, y } = effect.offset
  const reach = Math.max(effect.radius * 2, Math.abs(effect.spread))
  return r.ck.LTRBRect(
    Math.min(0, x) - reach,
    Math.min(0, y) - reach,
    width + Math.max(0, x) + reach,
    height + Math.max(0, y) + reach
  )
}

const hasVisible = (paints: readonly { visible: boolean }[]) => paints.some((p) => p.visible)

/** The outlines a file saved for what the layer draws, which its shadow follows exactly. */
function savedOutlines({ r, node, shape }: Shade): Path[] | null {
  if (shape !== node) return null
  if (hasVisible(node.fills)) return r.paths.fillGeometry(node)
  return node.childIds.length === 0 ? r.paths.strokeGeometry(node) : null
}

function drawSpread({ r, canvas }: Shade, path: Path, by: number, paint: Paint): void {
  const spread = spreadPath(r.ck, path, by)
  if (!spread) return
  canvas.drawPath(spread, paint)
  spread.delete()
}

/** Draws the layer's outline, `grow` larger than it is. */
function drawSilhouette(shade: Shade, grow: number, paint: Paint): void {
  const { r, canvas, shape } = shade
  if (!isPathShaped(shape)) {
    withShape(boxShape(r.ck, shape, { grow }), (box) => drawShape(canvas, box, paint))
    return
  }
  const body = bodyPath(r.ck, r.paths, shape)
  drawSpread(shade, body, grow, paint)
  body.delete()
}

/** Cuts the layer itself back out of its shadow, for one that must not show through it. */
function cutOutLayer(shade: Shade, saved: boolean): void {
  const { r, canvas, node, effect } = shade
  const eraser = r.brushes.shadeWith({ color: BLACK, blend: r.ck.BlendMode.DstOut })
  canvas.save()
  canvas.translate(-effect.offset.x, -effect.offset.y)
  if (saved) for (const path of r.paths.fillGeometry(node) ?? []) canvas.drawPath(path, eraser)
  else drawSilhouette(shade, 0, eraser)
  canvas.restore()
}

function drawShapeDropShadow(shade: Shade): void {
  const { r, canvas, node, shape, effect } = shade
  const saved = savedOutlines(shade)
  const onlyAround =
    effect.showShadowBehindNode === false && shape === node && !hasVisible(node.fills)
  canvas.save()
  enterCaster(shade, effect.offset)
  if (onlyAround) canvas.saveLayer(r.brushes.layerWith(), shadowBounds(shade))
  const paint = r.brushes.shadeWith({
    color: effect.color,
    mask: r.filters.edgeBlur(effect.radius / 2),
    blend: skiaBlend(r.ck, effect.blendMode)
  })
  if (saved) for (const path of saved) drawSpread(shade, path, effect.spread, paint)
  else drawSilhouette(shade, effect.spread, paint)
  if (onlyAround) {
    cutOutLayer(shade, saved !== null)
    canvas.restore()
  }
  canvas.restore()
}

/** Text casts its shadow as solid ink, whatever the brush drew before. */
function inkText({ r, canvas, shape }: Shade, opacity = 1): void {
  r.brushes.fill.setColor(skiaColor(r.ck, BLACK, opacity))
  renderText(r, canvas, shape)
}

function drawTextDropShadow(shade: Shade): void {
  const { r, canvas, effect } = shade
  const depth = canvas.save()
  enterCaster(shade, effect.offset)
  const layer = r.brushes.layerWith({
    blend: skiaBlend(r.ck, effect.blendMode),
    filter: r.filters.shadow(effect.radius / 2, effect.color)
  })
  canvas.saveLayer(layer, shadowBounds(shade))
  inkText(shade)
  canvas.restoreToCount(depth)
}

export function drawDropShadow(caster: CasterOnCanvas, effect: Effect): void {
  const shade = { ...caster, effect }
  if (shade.shape.type === 'TEXT') drawTextDropShadow(shade)
  else drawShapeDropShadow(shade)
}

/**
 * A shadow inside letters: the color everywhere the text is, less a blurred copy of the text
 * moved by the offset. Letters are only ever pixels here, so each step is a layer of its own.
 */
function drawTextInnerShadow(shade: Shade): void {
  const { r, canvas, shape: text, effect } = shade
  const { ck, brushes } = r
  const { SrcIn, DstOut } = ck.BlendMode
  const bounds = shadowBounds(shade)
  const opacity = text.fills.findLast((fill) => fill.visible)?.opacity
  const tint = ck.ColorFilter.MakeBlend(skiaColor(ck, effect.color), SrcIn)
  const black = ck.ColorFilter.MakeBlend(skiaColor(ck, BLACK), SrcIn)
  const { x, y } = offsetInside(shade)
  const reach = effect.radius * 2 + Math.max(Math.abs(x), Math.abs(y))

  const depth = canvas.save()
  enterCaster(shade, { x: 0, y: 0 })
  canvas.saveLayer(brushes.layerWith(), bounds)
  inkText(shade, opacity)
  canvas.saveLayer(brushes.layerWith({ blend: SrcIn, tint }), bounds)
  canvas.translate(x, y)
  canvas.saveLayer(brushes.layerWith({ filter: r.filters.fadingBlur(effect.radius / 2) }), bounds)
  canvas.drawRect(
    ck.LTRBRect(-reach, -reach, text.width + reach, text.height + reach),
    brushes.shadeWith({ color: BLACK })
  )
  canvas.saveLayer(brushes.layerWith({ blend: DstOut, tint: black }), bounds)
  inkText(shade, opacity)
  canvas.restoreToCount(depth)
  tint.delete()
  black.delete()
}

/** The shape's opening moved by `offset` and closed in by the spread, or null when it closes. */
function openingPath(r: SkiaRenderer, shape: SceneNode, offset: Vector, spread: number) {
  const { ck } = r
  if (!isPathShaped(shape)) {
    const box = boxShape(ck, shape, { grow: -spread, dx: offset.x, dy: offset.y })
    return withShape(box, (opening) => shapePath(ck, opening))
  }
  const body = bodyPath(ck, r.paths, shape)
  const moved = new ck.PathBuilder()
  moved.addPath(body, ck.Matrix.translated(offset.x, offset.y))
  body.delete()
  const movedPath = moved.detachAndDelete()
  const opening = spreadPath(ck, movedPath, -spread)
  movedPath.delete()
  return opening
}

/** A shadow inside a shape: everything around the shape's opening, blurred and clipped to it. */
function drawShapeInnerShadow(shade: Shade): void {
  const { r, canvas, shape, effect } = shade
  const { ck } = r
  const offset = offsetInside(shade)
  const opening = openingPath(r, shape, offset, effect.spread)
  if (!opening) return
  // Far enough out that the blur of its outer edge never reaches the shape.
  const reach = effect.radius * 2
  const slack = Math.max(0, -effect.spread)
  const around = new ck.PathBuilder()
  around.addRect(
    ck.LTRBRect(
      Math.min(0, offset.x - slack) - reach,
      Math.min(0, offset.y - slack) - reach,
      Math.max(0, offset.x + slack) + shape.width + reach,
      Math.max(0, offset.y + slack) + shape.height + reach
    )
  )
  const aroundPath = around.detachAndDelete()
  const shadow = ck.Path.MakeFromOp(aroundPath, opening, ck.PathOp.Difference)
  aroundPath.delete()
  opening.delete()
  if (!shadow) return

  canvas.save()
  enterCaster(shade, { x: 0, y: 0 })
  if (isPathShaped(shape)) {
    const body = bodyPath(ck, r.paths, shape)
    canvas.clipPath(body, ck.ClipOp.Intersect, true)
    body.delete()
  } else withShape(boxShape(ck, shape), (box) => clipToShape(ck, canvas, box))
  const paint = r.brushes.shadeWith({
    color: effect.color,
    filter: r.filters.fadingBlur(effect.radius / 2),
    blend: skiaBlend(ck, effect.blendMode)
  })
  canvas.drawPath(shadow, paint)
  canvas.restore()
  shadow.delete()
}

export function drawInnerShadow(caster: CasterOnCanvas, effect: Effect): void {
  const shade = { ...caster, effect }
  if (shade.shape.type === 'TEXT') drawTextInnerShadow(shade)
  else drawShapeInnerShadow(shade)
}

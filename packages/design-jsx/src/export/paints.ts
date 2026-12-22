import type { Effect, Fill, SceneNode, Stroke } from '@kalka/scene-graph'
import { colorToHex8 } from '@kalka/scene-graph/color'
import { isIdentityGradientTransform } from '@kalka/scene-graph/gradient'
import type { Color } from '@kalka/scene-graph/primitives'

import { GRADIENT_HELPER_NAMES } from '../values/paints'
import {
  HelperCall,
  plainValue,
  unless,
  type JSXFields,
  type JSXProp,
  type JSXValue
} from './value'

const hex = (color: Color): string => colorToHex8(color, color.a)

const HIDDEN = { visible: false }
const SHOWN = {}

/** What a paint, stroke or effect says when it is switched off. */
const visibility = (item: { visible: boolean }): JSXFields => (item.visible ? SHOWN : HIDDEN)

/** Files from Figma spell the default blend mode out on every paint. */
function blending({ blendMode }: Pick<Fill, 'blendMode'>): Fill['blendMode'] {
  return blendMode === 'NORMAL' || blendMode === 'PASS_THROUGH' ? undefined : blendMode
}

/** A helper's options, or nothing at all when each has its default. */
function options(fields: JSXFields): JSXFields | undefined {
  return Object.values(fields).some((value) => value !== undefined) ? fields : undefined
}

const gradientHelpers: Partial<Record<Fill['type'], string>> = GRADIENT_HELPER_NAMES

function paint(fill: Fill): JSXValue {
  const { type, color, opacity, gradientStops, gradientTransform } = fill
  const shared = { ...visibility(fill), blendMode: blending(fill) }
  if (type === 'SOLID')
    return new HelperCall(
      'solid',
      hex(color),
      options({ opacity: unless(color.a, opacity), ...shared })
    )
  const helper = gradientHelpers[type]
  // Images, patterns and other paints have no helper, and render back from their own fields.
  if (!helper || !gradientStops) return plainValue(fill)
  const isTurned = gradientTransform && !isIdentityGradientTransform(gradientTransform)
  return new HelperCall(
    helper,
    gradientStops.map((stop) => [hex(stop.color), stop.position]),
    options({
      opacity: unless(1, opacity),
      ...shared,
      transform: isTurned ? plainValue(gradientTransform) : undefined
    })
  )
}

/** The color of fills that `bg` or `color` can say: one solid paint, plainly shown. */
function plainColor([fill, ...others]: readonly Fill[]): string | undefined {
  const isPlain = others.length === 0 && fill.type === 'SOLID' && fill.visible && !blending(fill)
  // A color has one alpha; a paint with another opacity on top needs `solid`.
  return isPlain && fill.opacity === fill.color.a ? hex(fill.color) : undefined
}

export function fillProps({ type, fills }: SceneNode): JSXProp[] {
  if (fills.length === 0) return []
  const color = plainColor(fills)
  if (color === undefined) return [['fills', fills.map(paint)]]
  return [[type === 'TEXT' ? 'color' : 'bg', color]]
}

/** The stroke of a layer that `stroke` and the props beside it can say, if they can. */
function plainStroke(layer: SceneNode): Stroke | undefined {
  const [stroke, ...others] = layer.strokes
  if (layer.strokes.length === 0 || others.length > 0) return undefined
  const { visible, opacity, color, cap = layer.strokeCap, join = layer.strokeJoin } = stroke
  // `strokeCap` and `strokeJoin` set the layer's as well as the stroke's, so they have to agree.
  const agrees = cap === layer.strokeCap && join === layer.strokeJoin
  return visible && opacity === color.a && agrees ? stroke : undefined
}

function strokeFields(stroke: Stroke) {
  const { color, weight, align, dashPattern = [] } = stroke
  return {
    color: hex(color),
    weight: unless(1, weight),
    align: unless('inside', align.toLowerCase()),
    dash: dashPattern.length > 0 ? dashPattern : undefined
  }
}

function strokeValue(stroke: Stroke): JSXFields {
  const { color, ...line } = strokeFields(stroke)
  return {
    color,
    // The color carries the opacity when it is the same as its alpha.
    opacity: unless(stroke.color.a, stroke.opacity),
    ...line,
    cap: stroke.cap?.toLowerCase(),
    join: stroke.join?.toLowerCase(),
    ...visibility(stroke)
  }
}

function strokePaintProps(layer: SceneNode): JSXProp[] {
  if (layer.strokes.length === 0) return []
  const only = plainStroke(layer)
  if (!only) return [['strokes', layer.strokes.map(strokeValue)]]
  const { color, weight, align, dash } = strokeFields(only)
  return [
    ['stroke', color],
    ['strokeWidth', weight],
    ['strokeAlign', align],
    ['strokeDash', dash]
  ]
}

export function strokeProps(layer: SceneNode): JSXProp[] {
  const { dashPattern, strokeBrush, strokeWidthProfile } = layer
  return [
    ...strokePaintProps(layer),
    ['strokeCap', unless('none', layer.strokeCap.toLowerCase())],
    ['strokeJoin', unless('miter', layer.strokeJoin.toLowerCase())],
    ['dashPattern', dashPattern.length > 0 ? dashPattern : undefined],
    [
      'strokeWidthProfile',
      strokeWidthProfile.length > 0 ? plainValue(strokeWidthProfile) : undefined
    ],
    ['strokeBrush', strokeBrush ? plainValue(strokeBrush) : undefined],
    ['strokeWeights', layer.independentStrokeWeights ? sideWeights(layer) : undefined]
  ]
}

function sideWeights(layer: SceneNode): JSXFields {
  return {
    top: layer.borderTopWeight,
    right: layer.borderRightWeight,
    bottom: layer.borderBottomWeight,
    left: layer.borderLeftWeight
  }
}

function shadowCall(helper: string, effect: Effect): HelperCall {
  const { offset, radius, spread, color, showShadowBehindNode } = effect
  return new HelperCall(helper, {
    ...offset,
    radius,
    spread: unless(0, spread),
    color: hex(color),
    ...visibility(effect),
    blendMode: blending(effect),
    showShadowBehindNode
  })
}

function blurCall(helper: string, effect: Effect): HelperCall {
  const { radius, blurType, startRadius, startOffset, endOffset } = effect
  if (blurType !== 'PROGRESSIVE')
    return new HelperCall(helper, effect.visible ? radius : { radius, ...HIDDEN })
  return new HelperCall(helper, {
    radius,
    blurType,
    startRadius,
    startOffset: startOffset && { ...startOffset },
    endOffset: endOffset && { ...endOffset },
    ...visibility(effect)
  })
}

function noiseCall(effect: Effect): HelperCall {
  const { noiseType, color, secondaryColor, opacity, noiseSize, density } = effect
  return new HelperCall('noise', {
    noiseType,
    color: hex(color),
    secondaryColor: secondaryColor && hex(secondaryColor),
    opacity,
    noiseSize,
    density,
    blendMode: blending(effect),
    ...visibility(effect)
  })
}

function textureCall(effect: Effect): HelperCall {
  const { radius, noiseSize, clipToShape } = effect
  return new HelperCall('texture', {
    radius,
    noiseSize,
    clipToShape: clipToShape === false ? clipToShape : undefined,
    ...visibility(effect)
  })
}

function glassCall(effect: Effect): HelperCall {
  const { radius, refraction, depth, lightAngle, lightIntensity, dispersion } = effect
  return new HelperCall('glass', {
    radius,
    refraction,
    depth,
    lightAngle,
    lightIntensity,
    dispersion,
    ...visibility(effect)
  })
}

/** How each effect is written, as a call of the helper that makes it. */
const EFFECT_CALLS: Record<Effect['type'], (effect: Effect) => HelperCall> = {
  DROP_SHADOW: (effect) => shadowCall('dropShadow', effect),
  INNER_SHADOW: (effect) => shadowCall('innerShadow', effect),
  LAYER_BLUR: (effect) => blurCall('layerBlur', effect),
  BACKGROUND_BLUR: (effect) => blurCall('backgroundBlur', effect),
  FOREGROUND_BLUR: (effect) => blurCall('foregroundBlur', effect),
  NOISE: noiseCall,
  TEXTURE: textureCall,
  GLASS: glassCall
}

/** What `shadow` takes, `x y blur color`, for a drop shadow with nothing more to say. */
function plainShadow(effect: Effect): string | undefined {
  const { type, offset, radius, spread, color, showShadowBehindNode } = effect
  const isPlain = type === 'DROP_SHADOW' && spread === 0 && !blending(effect)
  if (!isPlain || showShadowBehindNode !== undefined) return undefined
  return [offset.x, offset.y, radius, hex(color)].join(' ')
}

/** The effects as `shadow` and `blur`, which put at most one of each on a layer, in that order. */
function plainEffects(effects: readonly Effect[]): JSXProp[] | undefined {
  if (!effects.every((effect) => effect.visible)) return undefined
  const shadow = plainShadow(effects[0])
  const [blur, ...others] = shadow === undefined ? effects : effects.slice(1)
  if (others.length > 0) return undefined
  const said: JSXProp = ['shadow', shadow]
  if (effects.length === 1 && shadow !== undefined) return [said]
  const isPlainBlur = blur.type === 'LAYER_BLUR' && blur.blurType !== 'PROGRESSIVE'
  return isPlainBlur ? [said, ['blur', blur.radius]] : undefined
}

export function effectProps({ effects }: SceneNode): JSXProp[] {
  if (effects.length === 0) return []
  return (
    plainEffects(effects) ?? [
      ['effects', effects.map((effect) => EFFECT_CALLS[effect.type](effect))]
    ]
  )
}

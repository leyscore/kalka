import { computed, type Ref } from 'vue'

import type { Fill } from '@kalka/scene-graph'
import { colorToCSS } from '@kalka/scene-graph/color'
import {
  DEFAULT_GRADIENT_TRANSFORM,
  defaultGradientStops,
  isGradientFill
} from '@kalka/scene-graph/gradient'
import type { Color } from '@kalka/scene-graph/primitives'

import type { FillActions, FillCategory } from './types'

export function fillCategory({ type }: Fill): FillCategory {
  if (isGradientFill(type)) return 'GRADIENT'
  return type === 'IMAGE' || type === 'VIDEO' ? type : 'SOLID'
}

export function fillIsTransparent(fill: Fill): boolean {
  if (fill.opacity < 1) return true
  const stops = isGradientFill(fill.type) ? fill.gradientStops : undefined
  const colors = stops ? stops.map((stop) => stop.color) : [fill.color]
  return colors.some((color) => color.a < 1)
}

/** A CSS background that shows the fill with its opacity, a gradient as its stops in a row. */
export function fillSwatchBackground(fill: Fill): string {
  const css = (color: Color) => colorToCSS({ ...color, a: color.a * fill.opacity })
  const stops = isGradientFill(fill.type) ? (fill.gradientStops ?? []) : []
  if (stops.length === 0) return css(fill.color)
  const list = stops.map(({ color, position }) => `${css(color)} ${position * 100}%`)
  return `linear-gradient(to right, ${list.join(', ')})`
}

/** What each kind of fill makes of another one. */
const CONVERSIONS: Record<FillCategory, (fill: Fill) => Fill> = {
  SOLID: (fill) => ({
    ...fill,
    type: 'SOLID',
    color: { ...(fill.gradientStops?.[0]?.color ?? fill.color) }
  }),
  GRADIENT: (fill) => ({
    ...fill,
    type: 'GRADIENT_LINEAR',
    gradientStops: fill.gradientStops?.length
      ? structuredClone(fill.gradientStops)
      : defaultGradientStops(fill.color),
    gradientTransform: fill.gradientTransform ?? { ...DEFAULT_GRADIENT_TRANSFORM }
  }),
  IMAGE: ({ videoHash: _clip, ...fill }) => ({ ...fill, type: 'IMAGE' }),
  // The image stays as the video's poster until a clip is chosen.
  VIDEO: (fill) => ({ ...fill, type: 'VIDEO' })
}

/** A fill's kind and preview, and the changes of kind, for any picker built around it. */
export function useFill(fill: Ref<Fill>, onUpdate: (fill: Fill) => void) {
  const category = computed(() => fillCategory(fill.value))
  const convertTo = (kind: FillCategory) => () => {
    if (category.value !== kind) onUpdate(CONVERSIONS[kind](fill.value))
  }
  const actions: FillActions = {
    toSolid: convertTo('SOLID'),
    toGradient: convertTo('GRADIENT'),
    toImage: convertTo('IMAGE'),
    toVideo: convertTo('VIDEO')
  }

  return {
    category,
    swatchBackground: computed(() => fillSwatchBackground(fill.value)),
    transparent: computed(() => fillIsTransparent(fill.value)),
    actions,
    ...actions
  }
}

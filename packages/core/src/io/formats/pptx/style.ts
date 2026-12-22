import type PptxGenJS from 'pptxgenjs'

import type { Color, Effect, Fill, SceneNode, Stroke } from '@kalka/scene-graph'
import { colorToHex } from '@kalka/scene-graph/color'

/** A layer's paints, effects, and text settings as PowerPoint's properties name them. */

const isShown = ({ visible }: { visible: boolean }) => visible

export function visibleFills({ fills }: { fills?: readonly Fill[] }): Fill[] {
  return fills?.filter(isShown) ?? []
}

export function firstVisibleFill(node: SceneNode): Fill | undefined {
  return node.fills.find(isShown)
}

export function firstVisibleStroke(node: SceneNode): Stroke | undefined {
  return node.strokes.find(isShown)
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100
}

const unit = (value: number) => Math.min(Math.max(value, 0), 1)

/** A color as six hexadecimal digits; PowerPoint keeps its transparency apart. */
export function hex(color: Color): string {
  return colorToHex(color).slice(1, 7)
}

/** The percentage PowerPoint calls transparency, for an opacity from 0 to 1. */
export function transparency(opacity: number): number {
  return Math.round((1 - unit(opacity)) * 100)
}

/** What a fill or a line takes to show a color at an opacity. */
export function solid(color: Color, opacity: number) {
  return { color: hex(color), transparency: transparency(opacity * color.a) }
}

/** What an element without a fill or a line takes, since PowerPoint gives it one otherwise. */
export const CLEAR = { color: 'FFFFFF', transparency: 100 } as const

// --- Corners ---

/** The one radius a rounded PowerPoint box has. */
export function cornerRadius(node: SceneNode): number {
  return node.independentCorners ? node.topLeftRadius : node.cornerRadius
}

export function hasUnevenCorners(node: SceneNode): boolean {
  const { independentCorners, topLeftRadius } = node
  const others = [node.topRightRadius, node.bottomRightRadius, node.bottomLeftRadius]
  const differs = (radius: number) => Math.abs(radius - topLeftRadius) > 1e-6
  return independentCorners && others.some(differs)
}

// --- Shadows ---

export const isShadow = ({ type }: Effect) => type === 'DROP_SHADOW' || type === 'INNER_SHADOW'

/**
 * A drop shadow without blur, which PowerPoint would still draw soft: it is drawn as a shape
 * under the layer instead. Undefined for a layer without one, or one the layer hides.
 */
export function hardShadow({ effects }: SceneNode): Effect | undefined {
  const shadow = effects.find((effect) => effect.visible && effect.type === 'DROP_SHADOW')
  if (!shadow || shadow.radius > 1) return undefined
  const { offset, spread } = shadow
  const peeksOut = spread > 0 || Math.abs(offset.x) >= 0.5 || Math.abs(offset.y) >= 0.5
  return peeksOut ? shadow : undefined
}

/** PowerPoint's own shadow, within the blur and distance it accepts. */
export function mapShadow(node: SceneNode, opacity: number): PptxGenJS.ShadowProps | undefined {
  const shadow = node.effects.find((effect) => effect.visible && isShadow(effect))
  if (!shadow) return undefined
  const { type, color, radius, offset } = shadow
  const direction = (Math.atan2(offset.y, offset.x) * 180) / Math.PI
  return {
    type: type === 'INNER_SHADOW' ? 'inner' : 'outer',
    color: hex(color),
    opacity: unit(color.a * opacity),
    blur: Math.min(Math.max(radius, 0), 100),
    offset: Math.min(Math.hypot(offset.x, offset.y), 200),
    angle: direction < 0 ? direction + 360 : direction
  }
}

// --- Text ---

export const HORIZONTAL_ALIGN = {
  LEFT: 'left',
  CENTER: 'center',
  RIGHT: 'right',
  JUSTIFIED: 'justify'
} as const satisfies Record<SceneNode['textAlignHorizontal'], PptxGenJS.HAlign>

export const VERTICAL_ALIGN = {
  TOP: 'top',
  CENTER: 'middle',
  BOTTOM: 'bottom'
} as const satisfies Record<SceneNode['textAlignVertical'], PptxGenJS.VAlign>

/** The characters a text shows once its case is applied. */
export function casedText({ text, textCase }: SceneNode): string {
  switch (textCase) {
    case 'UPPER':
      return text.toUpperCase()
    case 'LOWER':
      return text.toLowerCase()
    case 'TITLE':
      return text.replace(/\b\w/g, (letter) => letter.toUpperCase())
    default:
      return text
  }
}

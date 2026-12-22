import type { Effect, SceneNode, Stroke } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'

import type { PenEffect, PenNode, PenStroke } from './document'
import { parseSize } from './size'
import type { PenVariables } from './variables'

const asList = <Item>(value: Item | Item[]): Item[] => (Array.isArray(value) ? value : [value])

/** Fields of a layer, with the links to variables that go beside those it already has. */
export type LayerFields = Partial<SceneNode>

const STROKE_ALIGNS = new Map<string, Stroke['align']>([
  ['inside', 'INSIDE'],
  ['outside', 'OUTSIDE']
])
const JOINS = new Map<string | undefined, SceneNode['strokeJoin']>([
  ['round', 'ROUND'],
  ['bevel', 'BEVEL']
])
const CAPS = new Map<string | undefined, SceneNode['strokeCap']>([
  ['round', 'ROUND'],
  ['square', 'SQUARE']
])

export function fillFields(
  fill: NonNullable<PenNode['fill']>,
  variables: PenVariables
): LayerFields {
  const items = asList(fill).map((item) =>
    typeof item === 'string' ? { color: item, enabled: true } : item
  )
  return {
    fills: items.map((item) => {
      const color = variables.color(item.color)
      return { type: 'SOLID', visible: item.enabled !== false, opacity: color.a, color }
    }),
    boundVariables: variables.bindings(
      Object.fromEntries(items.map((item, index) => [`fills[${index}]`, item.color]))
    )
  }
}

export function strokeFields(stroke: PenStroke, variables: PenVariables): LayerFields {
  const { fill, thickness } = stroke
  if (!fill) return { strokes: [] }
  const color = variables.color(fill)
  const sides = typeof thickness === 'number' ? undefined : thickness
  const weight = typeof thickness === 'number' ? thickness : Math.max(...Object.values(thickness))
  return {
    strokes: [
      {
        type: 'SOLID',
        visible: true,
        color,
        opacity: color.a,
        weight,
        align: STROKE_ALIGNS.get(stroke.align) ?? 'CENTER',
        dashPattern: []
      }
    ],
    strokeJoin: JOINS.get(stroke.join) ?? 'MITER',
    strokeCap: CAPS.get(stroke.cap) ?? 'NONE',
    boundVariables: variables.bindings({ 'strokes[0]': fill }),
    ...(sides && {
      independentStrokeWeights: true,
      borderTopWeight: sides.top ?? 0,
      borderRightWeight: sides.right ?? 0,
      borderBottomWeight: sides.bottom ?? 0,
      borderLeftWeight: sides.left ?? 0
    })
  }
}

const SHADOW_COLOR = { r: 0, g: 0, b: 0, a: 0.25 }

/** A node's shadows; Kalka shows none of the format's other effects. */
export function convertEffects(effect: PenEffect | PenEffect[]): Effect[] {
  return asList(effect)
    .filter(({ type }) => type === 'shadow')
    .map(({ shadowType, color, offset = { x: 0, y: 0 }, blur = 0, spread = 0 }) => ({
      type: shadowType === 'inner' ? 'INNER_SHADOW' : 'DROP_SHADOW',
      visible: true,
      blendMode: 'NORMAL',
      color: color ? parseColor(color) : SHADOW_COLOR,
      offset,
      radius: blur,
      spread
    }))
}

export function cornerFields(
  radius: NonNullable<PenNode['cornerRadius']>,
  variables: PenVariables
): LayerFields {
  const [topLeft = 0, topRight = 0, bottomRight = 0, bottomLeft = 0] = asList(radius).map(
    (corner) => parseSize(corner, 0, variables).value
  )
  if (!Array.isArray(radius)) return { cornerRadius: topLeft }
  return {
    independentCorners: true,
    topLeftRadius: topLeft,
    topRightRadius: topRight,
    bottomRightRadius: bottomRight,
    bottomLeftRadius: bottomLeft
  }
}

type Look = Pick<PenNode, 'fill' | 'stroke' | 'effect' | 'cornerRadius'>

/** What a node sets of its look, all in one set of fields. */
export function lookFields(
  { fill, stroke, effect, cornerRadius }: Look,
  variables: PenVariables
): LayerFields {
  const parts = [
    fill === undefined ? {} : fillFields(fill, variables),
    stroke ? strokeFields(stroke, variables) : {},
    effect ? { effects: convertEffects(effect) } : {},
    cornerRadius === undefined ? {} : cornerFields(cornerRadius, variables)
  ]
  const bindings = parts.map(({ boundVariables }) => boundVariables)
  return Object.assign({}, ...parts, { boundVariables: Object.assign({}, ...bindings) })
}

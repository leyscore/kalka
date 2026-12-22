import type { SceneNode } from '@kalka/scene-graph'
import { writeLayerStyle, type WriteContext } from '@kalka/scene-graph/css-model'

import type { DesignStyleDeclaration } from '../types'

/** What still moves a box that is placed by its `left` and `top`. */
const MOVES_PLACED_BOX = /^(?:margin(?:-.*)?|grid-(?:area|column|row)(?:-start|-end)?)$/

/**
 * The CSS a layer keeps over what its fields write. A `border` its author wrote goes before the
 * sides the fields write one by one, as after them it would make them all the same again.
 */
function keptOver(
  written: DesignStyleDeclaration,
  kept: DesignStyleDeclaration
): DesignStyleDeclaration {
  const { border, ...rest } = kept
  if (border === undefined || !('border-left-width' in written)) return { ...written, ...kept }
  return { border, ...written, ...rest }
}

/**
 * A layer's size counts its padding and border, as `border-box` does. Under a kept `content-box`
 * they would be added to it on every read of the layout, and the layer would grow without end.
 */
function sizedByBorderBox(
  kept: DesignStyleDeclaration,
  written: DesignStyleDeclaration,
  layer: SceneNode
): DesignStyleDeclaration {
  if (kept['box-sizing'] !== 'content-box') return keptOver(written, kept)
  const style: DesignStyleDeclaration = {
    ...keptOver(written, kept),
    'box-sizing': 'border-box'
  }
  for (const side of ['width', 'height'] as const)
    if (kept[side]?.endsWith('px')) style[side] = `${layer[side]}px`
  return style
}

/**
 * A layer's CSS: its fields as the shared mapping writes them, under the CSS it keeps itself.
 *
 * A layer placed by its x and y is there already, margin and grid cell counted in. Were either
 * written too, a margin would push it on, and `left` and `top` would count from the corner of its
 * cell; reading that layout back would then move it further each time.
 */
export function layerStyle(layer: SceneNode, context: WriteContext): DesignStyleDeclaration {
  const style = sizedByBorderBox(layer.style, writeLayerStyle(layer, context), layer)
  const outOfFlow = style.position === 'absolute' || style.position === 'fixed'
  if (!outOfFlow || !('left' in style || 'top' in style)) return style
  return Object.fromEntries(
    Object.entries(style).filter(([property]) => !MOVES_PLACED_BOX.test(property))
  )
}

/** The same for a layer taken by itself, outside any parent and with variables as their values. */
export function standaloneLayerStyle(layer: SceneNode): DesignStyleDeclaration {
  return layerStyle(layer, { parent: undefined, css: (_field, value) => value })
}

/** What a box paints itself, and the drawing of a vector layer paints in its place. */
const BOX_PAINT = /^(?:background|border|box-shadow|outline|filter)/

/** What is left of a style for an element that is all drawing: its place, size and transform. */
export function withoutBoxPaint(style: DesignStyleDeclaration): DesignStyleDeclaration {
  return Object.fromEntries(Object.entries(style).filter(([property]) => !BOX_PAINT.test(property)))
}

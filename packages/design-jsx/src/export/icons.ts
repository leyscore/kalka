import {
  isIconModified,
  isPlacedIconName,
  readIcon,
  readIconTint,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import { colorToHex } from '@kalka/scene-graph/color'

import type { JSXProp } from './value'

/** What an icon is drawn in without a `color`. */
const BLACK = '#000000'

/** The color given to an icon, read off the first of its paths that follows it. */
function iconColor(graph: SceneGraph, icon: SceneNode): string | undefined {
  for (const path of graph.getChildren(icon.id)) {
    const tinted = readIconTint(path)
    const paints = [
      ...(tinted.includes('fill') ? path.fills.slice(0, 1) : []),
      ...(tinted.includes('stroke') ? path.strokes.slice(0, 1) : [])
    ]
    if (paints.length > 0) return colorToHex(paints[0].color)
  }
  return undefined
}

/**
 * What `<Icon>` needs to draw a layer again. Undefined for a layer that is not an icon, and for
 * an icon whose paths were edited: those are written as they are, since `<Icon>` would lose them.
 */
export function iconProps(graph: SceneGraph, layer: SceneNode): JSXProp[] | undefined {
  const icon = readIcon(layer)
  if (!icon || isIconModified(graph, layer)) return undefined
  const color = iconColor(graph, layer)
  return [
    ['name', icon.name],
    ['size', Math.round(Math.min(layer.width, layer.height))],
    ['color', color?.toLowerCase() === BLACK ? undefined : color],
    // The layer name someone gave it, when it is not the one it was placed with.
    ['label', isPlacedIconName(layer.name, icon.name) ? undefined : layer.name]
  ]
}

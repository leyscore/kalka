import type { SceneNode } from '@kalka/scene-graph'

import { CORNER_RADIUS_KEYS } from '#vue/shared/corners'

const ROUNDED_TYPES = new Set<SceneNode['type']>([
  'RECTANGLE',
  'ROUNDED_RECTANGLE',
  'FRAME',
  'COMPONENT',
  'INSTANCE'
])

export function hasCorners({ type }: SceneNode): boolean {
  return ROUNDED_TYPES.has(type)
}

export function cornersDiffer(node: SceneNode): boolean {
  return CORNER_RADIUS_KEYS.some((corner) => node[corner] !== node.topLeftRadius)
}

/** Whether one variable sets the four corners, which then read as a single radius. */
export function sharesOneCornerVariable({ boundVariables }: SceneNode): boolean {
  const variable = boundVariables.topLeftRadius
  return !!variable && CORNER_RADIUS_KEYS.every((corner) => boundVariables[corner] === variable)
}

/** Four corners a single field can stand for although the layer stores each of them. */
export function cornersReadAsOne(node: SceneNode): boolean {
  return sharesOneCornerVariable(node) && !cornersDiffer(node)
}

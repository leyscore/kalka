import type { SceneNode } from '@kalka/scene-graph'

import type { CornerRadiusKey } from '#vue/controls/appearance/types'

/** A layer's four corners, clockwise from the top left. */
export const CORNERS: CornerRadiusKey[] = [
  'topLeftRadius',
  'topRightRadius',
  'bottomRightRadius',
  'bottomLeftRadius'
]

const ROUNDED_TYPES = new Set<SceneNode['type']>([
  'RECTANGLE',
  'ROUNDED_RECTANGLE',
  'FRAME',
  'COMPONENT',
  'INSTANCE'
])

export type CornerFields = Pick<SceneNode, CornerRadiusKey | 'cornerRadius' | 'independentCorners'>

export function hasCorners({ type }: SceneNode): boolean {
  return ROUNDED_TYPES.has(type)
}

export function cornersDiffer(node: SceneNode): boolean {
  return CORNERS.some((corner) => node[corner] !== node.topLeftRadius)
}

/** Whether one variable sets the four corners, which then read as a single radius. */
export function sharesOneCornerVariable({ boundVariables }: SceneNode): boolean {
  const variable = boundVariables.topLeftRadius
  return !!variable && CORNERS.every((corner) => boundVariables[corner] === variable)
}

/** Four corners a single field can stand for although the layer stores each of them. */
export function cornersReadAsOne(node: SceneNode): boolean {
  return sharesOneCornerVariable(node) && !cornersDiffer(node)
}

export function cornerFields(node: SceneNode): CornerFields {
  const { cornerRadius, independentCorners } = node
  const { topLeftRadius, topRightRadius, bottomRightRadius, bottomLeftRadius } = node
  return {
    cornerRadius,
    independentCorners,
    topLeftRadius,
    topRightRadius,
    bottomRightRadius,
    bottomLeftRadius
  }
}

/** The same radius at each corner. */
export function everyCorner(radius: number): Pick<SceneNode, CornerRadiusKey> {
  return {
    topLeftRadius: radius,
    topRightRadius: radius,
    bottomRightRadius: radius,
    bottomLeftRadius: radius
  }
}

/** One radius for the whole layer. */
export function uniformCorners(radius: number): CornerFields {
  return { cornerRadius: radius, independentCorners: false, ...everyCorner(radius) }
}

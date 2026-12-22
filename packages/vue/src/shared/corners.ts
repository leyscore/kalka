import { pick } from 'es-toolkit/object'

import type { SceneNode } from '@kalka/scene-graph'

export type CornerPosition = 'nw' | 'ne' | 'se' | 'sw'

/** Where a layer keeps the radius of each corner, clockwise from the top left. */
export const CORNER_RADIUS = {
  nw: 'topLeftRadius',
  ne: 'topRightRadius',
  se: 'bottomRightRadius',
  sw: 'bottomLeftRadius'
} as const satisfies Record<CornerPosition, keyof SceneNode>

export const CORNER_POSITIONS = Object.keys(CORNER_RADIUS) as CornerPosition[]

export type CornerRadiusKey = (typeof CORNER_RADIUS)[CornerPosition]
export const CORNER_RADIUS_KEYS: CornerRadiusKey[] = Object.values(CORNER_RADIUS)

/** All that a layer says of its corners. */
export type CornerRadii = Pick<SceneNode, CornerRadiusKey | 'cornerRadius' | 'independentCorners'>

export function cornerRadiiOf(node: CornerRadii): CornerRadii {
  return pick(node, [...CORNER_RADIUS_KEYS, 'cornerRadius', 'independentCorners'])
}

/** The same radius at every corner, as one radius for the whole layer. */
export function uniformRadii(radius: number): CornerRadii {
  return { cornerRadius: radius, independentCorners: false, ...eachCorner(() => radius) }
}

export function eachCorner(
  radiusAt: (corner: CornerPosition) => number
): Pick<SceneNode, CornerRadiusKey> {
  return {
    [CORNER_RADIUS.nw]: radiusAt('nw'),
    [CORNER_RADIUS.ne]: radiusAt('ne'),
    [CORNER_RADIUS.se]: radiusAt('se'),
    [CORNER_RADIUS.sw]: radiusAt('sw')
  }
}

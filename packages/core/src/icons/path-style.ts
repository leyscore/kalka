import type { SceneNode, Stroke } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

import type { PathStroke } from './types'

/** Each SVG `stroke-linecap` and `stroke-linejoin` as layers name them. */
const CAPS = new Map<string, SceneNode['strokeCap']>([
  ['round', 'ROUND'],
  ['square', 'SQUARE']
])
const JOINS = new Map<string, SceneNode['strokeJoin']>([
  ['round', 'ROUND'],
  ['bevel', 'BEVEL']
])

/** A stroke as an SVG draws it: centered on the path, with flat ends and sharp corners unless set. */
export function strokeOf({ width, linecap, linejoin }: PathStroke, color: Color): Stroke {
  return {
    type: 'SOLID',
    color,
    opacity: 1,
    visible: true,
    weight: width,
    align: 'CENTER',
    cap: CAPS.get(linecap) ?? 'NONE',
    join: JOINS.get(linejoin) ?? 'MITER'
  }
}

/**
 * The cap and join a layer needs for its stroke. `.fig` files store these on the node, not on the
 * stroke paint, so a vector that sets only `Stroke.cap`/`Stroke.join` loses them when reopened.
 */
export function pathStrokeLineStyle({
  cap = 'NONE',
  join = 'MITER'
}: Stroke): Pick<SceneNode, 'strokeCap' | 'strokeJoin'> {
  return { strokeCap: cap, strokeJoin: join }
}

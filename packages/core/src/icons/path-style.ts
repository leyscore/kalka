import type { SceneNode, Stroke } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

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
export function createPathStroke(
  color: Color,
  weight: number,
  linecap: string,
  linejoin: string
): Stroke {
  const cap = CAPS.get(linecap) ?? 'NONE'
  const join = JOINS.get(linejoin) ?? 'MITER'
  return { type: 'SOLID', color, opacity: 1, visible: true, weight, align: 'CENTER', cap, join }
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

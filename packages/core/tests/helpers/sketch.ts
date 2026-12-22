import type { Color, Effect, Fill, SceneGraph, SceneNode, Stroke } from '@kalka/scene-graph'

type Fields = Partial<SceneNode>
type RawFields = SceneNode['source']['fig']['rawNodeFields']

export const color = (r: number, g: number, b: number, a = 1): Color => ({ r, g, b, a })

export function solid(r: number, g: number, b: number, opacity = 1): Fill {
  return { type: 'SOLID', color: color(r, g, b), opacity, visible: true, blendMode: 'NORMAL' }
}

export function line(weight: number, paint: Fill): Stroke {
  return { type: 'SOLID', color: paint.color, opacity: 1, visible: true, weight, align: 'INSIDE' }
}

export function shadow(y: number, radius: number, alpha = 0.25): Effect {
  return {
    type: 'DROP_SHADOW',
    color: color(0, 0, 0, alpha),
    offset: { x: 0, y },
    radius,
    spread: 0,
    visible: true,
    blendMode: 'NORMAL'
  }
}

export const box = (x: number, y: number, width: number, height: number): Fields => ({
  x,
  y,
  width,
  height
})

/** Adds a layer, on the first page unless it goes in another one. */
export function add(
  graph: SceneGraph,
  type: SceneNode['type'],
  name: string,
  fields: Fields = {},
  parent: SceneNode = graph.getPages()[0]
): SceneNode {
  return graph.createNode(type, parent.id, { name, ...fields })
}

/** What a layer keeps of the record that it was read from. */
interface Record {
  raw?: RawFields
  orderKey?: string
  size?: SceneNode['source']['fig']['rawSize']
  transform?: SceneNode['source']['fig']['rawTransform']
}

/** Makes a layer one that was read from a `.fig`, where it had this id and these fields. */
export function readFrom(
  graph: SceneGraph,
  node: SceneNode,
  id: string | null,
  { raw = {}, orderKey, size, transform }: Record = {}
): SceneNode {
  graph.editNodeRaw(node.id, (draft) => {
    const source = structuredClone(draft.source)
    source.format = 'fig'
    if (id) source.id = id
    if (orderKey) source.orderKey = orderKey
    if (size) source.fig.rawSize = size
    if (transform) source.fig.rawTransform = transform
    Object.assign(source.fig.rawNodeFields, raw)
    draft.source = source
  })
  return node
}

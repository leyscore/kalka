import type { Color, Fill, SceneGraph, SceneNode, Stroke } from '@kalka/scene-graph'

type Fields = Partial<SceneNode>

/** A layer with those inside it, before it has a place in a document. */
export interface Sketch {
  type: SceneNode['type']
  fields: Fields
  children: readonly Sketch[]
  /** The component that an instance shows, whose layers come with it. */
  of?: SceneNode
}

const sketching =
  (type: SceneNode['type']) =>
  (name: string, fields: Fields = {}, ...children: Sketch[]): Sketch => ({
    type,
    fields: { name, ...fields },
    children
  })

export const frame = sketching('FRAME')
export const ellipse = sketching('ELLIPSE')
export const rectangle = sketching('RECTANGLE')
export const section = sketching('SECTION')
export const star = sketching('STAR')
export const vector = sketching('VECTOR')
export const component = sketching('COMPONENT')
export const words = (name: string, text: string, fields: Fields = {}) =>
  sketching('TEXT')(name, { text, ...fields })

export function use(of: SceneNode, name: string, fields: Fields = {}): Sketch {
  return { type: 'INSTANCE', of, fields: { name, ...fields }, children: [] }
}

export function draw(graph: SceneGraph, parentId: string, sketch: Sketch): SceneNode {
  const { type, of, fields, children } = sketch
  const node = of
    ? graph.createInstance(of.id, parentId, fields)
    : graph.createNode(type, parentId, fields)
  if (!node) throw new Error(`${of?.name} has no instance`)
  for (const child of children) draw(graph, node.id, child)
  return node
}

export const size = (width: number, height: number): Fields => ({ width, height })
export const at = (x: number, y: number, width: number, height: number): Fields => ({
  x,
  y,
  width,
  height
})

export function solid(r: number, g: number, b: number, a = 1): Fill {
  return { type: 'SOLID', color: { r, g, b, a }, opacity: a, visible: true }
}

/** A line of this weight in one color, drawn inside the edge of a layer. */
export function line(weight: number, { color, opacity }: Fill): Stroke {
  return { type: 'SOLID', color, opacity, weight, visible: true, align: 'INSIDE' }
}

type Transform = NonNullable<Fill['gradientTransform']>

/** A paint that goes from the first color to the last, straight across the layer. */
export function gradient(
  type: Fill['type'],
  colors: Color[],
  transform: Partial<Transform> = {}
): Fill {
  const across = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
  const last = colors.length - 1
  return {
    ...solid(0, 0, 0),
    type,
    gradientStops: colors.map((color, index) => ({ color, position: index / last })),
    gradientTransform: Object.assign(across, transform)
  }
}

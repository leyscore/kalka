import type {
  Color,
  ComponentPropertyDefinition,
  Effect,
  Fill,
  SceneGraph,
  SceneNode,
  Stroke
} from '@kalka/scene-graph'

type Fields = Partial<SceneNode>
type RawFields = SceneNode['source']['fig']['rawNodeFields']

export const color = (r: number, g: number, b: number, a = 1): Color => ({ r, g, b, a })

export function solid(r: number, g: number, b: number, opacity = 1) {
  const paint = { ...paintOf(color(r, g, b)), opacity, blendMode: 'NORMAL' as const }
  return paint satisfies Fill
}

/** An opaque fill of one color. */
export const paintOf = (paint: Color) =>
  ({ type: 'SOLID', color: paint, opacity: 1, visible: true }) satisfies Fill

/** An opaque stroke of one color; `rest` says how it sits on the path. */
export const strokeOf = (
  paint: Color,
  weight: number,
  rest: Omit<Partial<Stroke>, 'type' | 'color' | 'weight'> = {}
) => ({ ...paintOf(paint), weight, align: 'CENTER', ...rest }) satisfies Stroke

/** An image that covers its layer, unless `rest` places it otherwise. */
export const pictureOf = (imageHash: string, rest: Partial<Fill> = {}): Fill => ({
  ...paintOf(color(0, 0, 0)),
  type: 'IMAGE',
  imageHash,
  imageScaleMode: 'FILL',
  ...rest
})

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

type Sizing = SceneNode['primaryAxisSizing']

/** Auto layout one way, with how its length and then its breadth are decided. */
export const stacked = (
  layoutMode: 'HORIZONTAL' | 'VERTICAL',
  along: Sizing = 'HUG',
  across: SceneNode['counterAxisSizing'] = 'HUG'
) => ({ layoutMode, primaryAxisSizing: along, counterAxisSizing: across })

/** The same padding on every side. */
export const paddedBy = (space: number) => ({
  paddingTop: space,
  paddingRight: space,
  paddingBottom: space,
  paddingLeft: space
})

/** A stroke that is this wide at the top, right, bottom and left. */
export const edges = (top: number, right: number, bottom: number, left: number) => ({
  independentStrokeWeights: true,
  borderTopWeight: top,
  borderRightWeight: right,
  borderBottomWeight: bottom,
  borderLeftWeight: left
})

/** A property that chooses between variants, the first of them unless told. */
export const variantProperty = (
  name: string,
  variantOptions: string[],
  id = name
): ComponentPropertyDefinition => ({
  id,
  name,
  type: 'VARIANT',
  defaultValue: variantOptions[0],
  variantOptions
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

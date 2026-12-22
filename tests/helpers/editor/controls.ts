import {
  emptyBehaviour,
  SceneGraph,
  withBehaviour,
  type Behaviour,
  type ComponentPropertyDefinition,
  type SceneNode
} from '@kalka/scene-graph'

/** A layer of a drawing, the part of a control it is for, and what it holds. */
export interface Drawn extends Partial<Omit<SceneNode, 'name'>> {
  part?: string
  /** The words of a text layer. The part of one is the text property its words come from. */
  words?: string
  holds?: Record<string, Drawn>
}

interface Variants {
  /** The property its variants differ by, and a value for each. The first is the default. */
  by: string
  values: string[]
}

interface Control {
  name: string
  behaviour: Partial<Behaviour> & Pick<Behaviour, 'kind'>
  variants?: Variants
  /** Text properties, with the words each starts with. */
  texts?: Record<string, string>
  /** How it looks, for each value of its variants. */
  look: (value: string) => Drawn
}

/** One color, from its red, green and blue out of 255. */
export const color = ([r, g, b]: number[]): SceneNode['fills'] => [
  { type: 'SOLID', color: { r: r / 255, g: g / 255, b: b / 255, a: 1 }, opacity: 1, visible: true }
]

/** Where a layer is in its parent, and its size. */
export const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })

function fillIn(graph: SceneGraph, node: SceneNode, { part, words, holds = {}, ...look }: Drawn) {
  graph.updateNode(node.id, {
    ...look,
    ...(words && { text: words }),
    ...(part && {
      componentPropertyReferences: [
        { propertyId: part, field: words === undefined ? 'SLOT_CONTENT' : 'TEXT' }
      ]
    })
  })
  for (const [name, child] of Object.entries(holds)) {
    const type = child.words === undefined ? 'FRAME' : 'TEXT'
    fillIn(graph, graph.createNode(type, node.id, { name }), child)
  }
}

/** Draws a control as a component, or as a set of variants, in a document of its own. */
export function drawControl(
  { name, behaviour, variants, texts = {}, look }: Control,
  graph = new SceneGraph()
): SceneGraph {
  const page = graph.getPages()[0].id
  const properties: ComponentPropertyDefinition[] = Object.entries(texts).map(
    ([id, defaultValue]) => ({ id, name: id, type: 'TEXT', defaultValue })
  )
  if (variants) {
    const [defaultValue] = variants.values
    properties.unshift({
      id: 'variant',
      name: variants.by,
      type: 'VARIANT',
      defaultValue,
      variantOptions: variants.values
    })
  }
  const control = graph.createNode(variants ? 'COMPONENT_SET' : 'COMPONENT', page, {
    name,
    componentPropertyDefinitions: properties
  })
  for (const value of variants?.values ?? []) {
    const variant = graph.createNode('COMPONENT', control.id, {
      name: `${variants?.by}=${value}`,
      componentPropertyValues: { [variants?.by ?? '']: value }
    })
    fillIn(graph, variant, look(value))
  }
  if (!variants) fillIn(graph, control, look(''))
  graph.updateNode(control.id, {
    pluginData: withBehaviour(control, { ...emptyBehaviour(behaviour.kind), ...behaviour })
  })
  return graph
}

/** The layer of a document with this name. */
export function layerNamed(graph: SceneGraph, name: string): SceneNode {
  for (const node of graph.getAllNodes()) if (node.name === name) return node
  throw new Error(`Nothing is named ${name}`)
}

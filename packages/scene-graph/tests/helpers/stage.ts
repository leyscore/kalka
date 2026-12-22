import { SceneGraph, type NodeType, type SceneNode } from '@kalka/scene-graph'

type Fields = Partial<SceneNode>

/** A layer to draw, with those in it. */
export interface Sketch {
  type: NodeType
  name: string
  fields: Fields
  layers: Sketch[]
  /** The name of the component that it is an instance of. */
  of?: string
}

const pen =
  (type: NodeType) =>
  (name: string, fields: Fields = {}, ...layers: Sketch[]): Sketch => ({
    type,
    name,
    fields,
    layers
  })

export const frame = pen('FRAME')
export const group = pen('GROUP')
export const section = pen('SECTION')
export const box = pen('RECTANGLE')
export const text = pen('TEXT')
export const component = pen('COMPONENT')
export const variants = pen('COMPONENT_SET')

/** An instance, with what its component holds, of a component drawn before it. */
export const use = (of: string, fields: Fields = {}): Sketch => ({
  type: 'INSTANCE',
  name: of,
  fields,
  layers: [],
  of
})

/** Where a layer is and how large, as fields. */
export const at = (x: number, y: number, width = 100, height = width): Fields => ({
  x,
  y,
  width,
  height
})

/** A document drawn from sketches, whose layers go by their names. */
export class Stage {
  readonly graph: SceneGraph
  readonly page: string

  constructor(sketches: readonly Sketch[] = [], graph = new SceneGraph()) {
    this.graph = graph
    this.page = graph.getPages()[0].id
    this.draw(this.page, ...sketches)
  }

  draw(parentId: string, ...sketches: Sketch[]): void {
    for (const { type, name, fields, layers, of } of sketches) {
      if (of) this.instance(of, fields, parentId)
      else this.draw(this.graph.createNode(type, parentId, { name, ...fields }).id, ...layers)
    }
  }

  /** An instance of the component with this name, on the page unless put elsewhere. */
  instance(of: string, fields: Fields = {}, parentId = this.page): SceneNode {
    const made = this.graph.createInstance(this.id(of), parentId, fields)
    if (!made) throw new Error(`No instance could be made of ${of}`)
    return made
  }

  /** The first layer with this name, the page's own ones before copies in later instances. */
  readonly layer = (name: string): SceneNode => {
    const found = this.graph.flattenTree().find(({ node }) => node.name === name)
    if (!found) throw new Error(`No layer is called ${name}`)
    return found.node
  }

  readonly id = (name: string): string => this.layer(name).id

  /** The layer reached from another by the names of those on the way to it. */
  readonly within = (from: SceneNode, ...names: string[]): SceneNode => {
    let reached = from
    for (const name of names) {
      const next = this.graph.getChildren(reached.id).find((child) => child.name === name)
      if (!next) throw new Error(`${reached.name} holds no ${name}`)
      reached = next
    }
    return reached
  }

  /** The names of the layers right inside one, in order. */
  readonly inside = (parentId: string): string[] =>
    this.graph.getChildren(parentId).map(({ name }) => name)
}

export const stage = (...sketches: Sketch[]) => new Stage(sketches)

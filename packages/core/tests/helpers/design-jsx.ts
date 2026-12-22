import { renderJSX } from '@kalka/core/design-jsx'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

/** A document that design JSX draws in. */
export class Canvas {
  constructor(readonly graph = new SceneGraph()) {}

  /** Draws JSX on the first page, and gives its first layer with what the renderer says of it. */
  async render(jsx: string) {
    const [result] = await renderJSX(this.graph, jsx)
    if (!result) throw new Error('The JSX draws nothing')
    return { layer: this.at(result.id), warnings: result.warnings }
  }

  at(id: string): SceneNode {
    const layer = this.graph.getNode(id)
    if (!layer) throw new Error(`No layer ${id}`)
    return layer
  }

  /** The layers in one, which `names` may lead further down to. */
  inside({ id }: SceneNode, ...names: string[]): SceneNode[] {
    const layers = this.graph.getChildren(id)
    const [name, ...deeper] = names
    if (name === undefined) return layers
    const next = layers.find((layer) => layer.name === name)
    if (!next) throw new Error(`No ${name} among ${layers.map((layer) => layer.name).join(', ')}`)
    return this.inside(next, ...deeper)
  }

  named(name: string): SceneNode {
    const layers = [...this.graph.getAllNodes()].filter((layer) => layer.name === name)
    if (layers.length !== 1) throw new Error(`${layers.length} layers are called ${name}`)
    return layers[0]
  }
}

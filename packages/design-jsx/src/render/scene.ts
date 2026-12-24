import { pick } from 'es-toolkit/object'

import type { NodeType, SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { ControlBuilder } from '../behaviours/control'
import { renderRekaElement, type ControlRenderer } from '../behaviours/render'
import { layerTypeOf } from '../schema'
import { childElements, FRAGMENT, type TreeNode } from '../tree'
import { renderArtwork } from './artwork'
import { inferVariantProperties, type ComponentFinder } from './components'
import { ElementReader } from './element'
import { renderInstance } from './instance'
import { collectInteractions } from './interactions'
import type { LayerListener, RenderOptions } from './options'
import type { DesignJSXServices } from './services'

/** A root that was rendered, as tools report it. */
export interface RenderResult extends Pick<SceneNode, 'id' | 'name' | 'type' | 'childIds'> {
  /** What the JSX asked for that was left out. On the first root, for all of them. */
  warnings?: string[]
}

/** What a render draws in: a document, the components it has, and the engine to draw with. */
export interface RenderScene<Artwork> {
  graph: SceneGraph
  components: ComponentFinder
  services: DesignJSXServices<Artwork>
}

/** Draws the elements of one render, sharing what it looks up in the document. */
class SceneRenderer<Artwork> implements ControlRenderer {
  readonly graph: SceneGraph
  private readonly reader: ElementReader

  constructor(
    private readonly scene: RenderScene<Artwork>,
    private readonly onLayer: LayerListener
  ) {
    this.graph = scene.graph
    this.reader = new ElementReader(scene.graph)
  }

  async render(tree: TreeNode, parentId: string, control?: ControlBuilder): Promise<SceneNode> {
    const layer = await this.draw(tree, parentId, control)
    this.onLayer(tree, layer)
    return layer
  }

  create(type: NodeType, tree: TreeNode, parentId: string): SceneNode {
    const { fields, bindings } = this.reader.read(tree, type, parentId)
    const layer = this.graph.createNode(type, parentId, fields)
    for (const [field, variableId] of Object.entries(bindings))
      this.graph.bindVariable(layer.id, field, variableId)
    return layer
  }

  instance(tree: TreeNode, parentId: string): SceneNode {
    return renderInstance(this.graph, this.reader, this.scene.components, tree, parentId)
  }

  inferVariants(setId: string): void {
    inferVariantProperties(this.graph, setId)
  }

  private async draw(
    tree: TreeNode,
    parentId: string,
    control: ControlBuilder | undefined
  ): Promise<SceneNode> {
    if (tree.type === 'instance') return this.instance(tree, parentId)
    if (tree.type === 'icon' || tree.type === 'svg')
      return renderArtwork(this.scene, tree, parentId)
    const type = layerTypeOf(tree.type)
    if (!type) {
      const layer = await renderRekaElement(this, tree, { parentId, control })
      if (layer) return layer
      throw new Error(`Unknown element: <${tree.type}>`)
    }
    const layer = this.create(type, tree, parentId)
    for (const child of childElements(tree)) await this.render(child, layer.id, control)
    if (type === 'COMPONENT_SET') this.inferVariants(layer.id)
    return layer
  }
}

/** Draws a tree, or each element of a fragment, then lays the document out once. */
export async function renderRoots<Artwork>(
  scene: RenderScene<Artwork>,
  tree: TreeNode,
  options: RenderOptions = {}
): Promise<RenderResult[]> {
  const { graph, services } = scene
  const roots = tree.type === FRAGMENT ? childElements(tree) : [tree]
  if (roots.length === 0) throw new Error('JSX must return a Figma element (Frame, Text, etc)')
  const { x, y, parentId = graph.getPages()[0].id } = options

  // Interactions go to layers by name, some of them drawn later, so they wait for all of them.
  const interactions = collectInteractions(graph, options.onNode)
  const renderer = new SceneRenderer(scene, interactions.onNode)
  const layers: SceneNode[] = []
  for (const root of roots) {
    const layer = await renderer.render(root, parentId)
    if (x !== undefined || y !== undefined) graph.updateNode(layer.id, { x, y })
    layers.push(layer)
  }
  const warnings = interactions.apply(layers, parentId)
  services.layout(graph)

  const results = layers.map((layer): RenderResult =>
    pick(layer, ['id', 'name', 'type', 'childIds'])
  )
  if (warnings.length > 0) results[0].warnings = warnings
  return results
}

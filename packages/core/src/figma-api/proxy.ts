import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { handoffMethods, handoffProperties } from './handoff'
import { LAYER, LayerHandle, type NodeProxyHost } from './layer'
import type { FigmaFrameNode, FigmaInstanceNode } from './node-types'
import { overrideMethods, overrideProperties } from './overrides'
import { pluginDataMethods } from './plugin-data'
import { componentMethods, componentProperties } from './properties/component'
import { layoutProperties } from './properties/layout'
import { lookMethods, lookProperties } from './properties/look'
import { placeMethods, placeProperties } from './properties/place'
import { strokeProperties } from './properties/stroke'
import { textMethods, textProperties } from './properties/text'
import { variableMethods, variableProperties } from './properties/variables'
import { vectorMethods, vectorProperties } from './properties/vector'
import { defineMethods, defineProperties, type MethodsOf, type PropertiesOf } from './property'
import { prototypeMethods, prototypeProperties } from './prototype'
import { layerJSON } from './serialization'
import { slotMethods, slotProperties } from './slots'
import { duplicate, moveInto, nodesBelow, removeLayer } from './tree'

/** The node a layer is, over the handle every property and method goes through. */
class LayerMembers {
  readonly [LAYER]: LayerHandle

  constructor(layer: LayerHandle) {
    this[LAYER] = layer
  }
}

const properties = {
  ...placeProperties,
  ...lookProperties,
  ...strokeProperties,
  ...layoutProperties,
  ...textProperties,
  ...variableProperties,
  ...overrideProperties,
  ...prototypeProperties,
  ...handoffProperties
}

const methods = {
  ...placeMethods,
  ...lookMethods,
  ...textMethods,
  ...variableMethods,
  ...overrideMethods,
  ...prototypeMethods,
  ...handoffMethods,
  ...pluginDataMethods
}

defineProperties(LayerMembers.prototype, properties)
defineMethods(LayerMembers.prototype, methods)
// What only components, instances, and slots have is typed by Figma's own node types, which
// `./node-types` puts over a proxy.
defineProperties(LayerMembers.prototype, { ...componentProperties, ...slotProperties })
defineMethods(LayerMembers.prototype, { ...componentMethods, ...slotMethods })

type Properties = PropertiesOf<typeof properties & typeof vectorProperties>
type Methods = MethodsOf<typeof methods & typeof vectorMethods>

const NodeMembers = LayerMembers as new (layer: LayerHandle) => LayerMembers & Properties & Methods

/** The layer when it is of the type a method works on; otherwise the method refuses it. */
function requireType({ node }: LayerHandle, type: SceneNode['type'], refusal: string): SceneNode {
  if (node.type !== type) throw new Error(refusal)
  return node
}

type Test = (node: FigmaNodeProxy) => boolean

/** A layer as Figma's Plugin API shows it to scripts. */
export class FigmaNodeProxy extends NodeMembers {
  constructor(id: string, scene: SceneGraph, host: NodeProxyHost) {
    super(new LayerHandle(scene, id, host))
    if (scene.getNode(id)?.type !== 'VECTOR') return
    // Scripts tell vectors by these being there, so only vectors have them.
    const own = { configurable: true, enumerable: true }
    defineProperties(this, vectorProperties, own)
    defineMethods(this, vectorMethods, own)
  }

  get parent(): FigmaNodeProxy | null {
    const { node, host } = this[LAYER]
    return node.parentId ? host.wrapNode(node.parentId) : null
  }

  get children(): FigmaNodeProxy[] {
    const { scene, id, host } = this[LAYER]
    return scene.getChildren(id).map((child) => host.wrapNode(child.id))
  }

  appendChild(child: FigmaNodeProxy): void {
    const { [LAYER]: layer } = this
    const { id } = child[LAYER]
    moveInto(layer, child[LAYER], 'appendChild')
    // A child already here moves to the end, as Figma does; reparenting leaves it in place.
    const { childIds } = layer.node
    if (childIds.at(-1) !== id) layer.scene.insertChildAt(id, layer.id, childIds.length - 1)
  }

  insertChild(index: number, child: FigmaNodeProxy): void {
    const { [LAYER]: layer } = this
    moveInto(layer, child[LAYER], 'insertChild')
    layer.scene.reorderChild(child[LAYER].id, layer.id, index)
  }

  clone(): FigmaNodeProxy {
    return this[LAYER].host.wrapNode(duplicate(this[LAYER]).id)
  }

  remove(): void {
    removeLayer(this[LAYER])
  }

  findAll(callback: Test = () => true): FigmaNodeProxy[] {
    const found: FigmaNodeProxy[] = []
    for (const node of nodesBelow(this[LAYER])) if (callback(node)) found.push(node)
    return found
  }

  findOne(callback: Test): FigmaNodeProxy | null {
    for (const node of nodesBelow(this[LAYER])) if (callback(node)) return node
    return null
  }

  findChild(callback: Test): FigmaNodeProxy | null {
    return this.children.find((node) => callback(node)) ?? null
  }

  findChildren(callback: Test = () => true): FigmaNodeProxy[] {
    return this.children.filter((node) => callback(node))
  }

  findAllWithCriteria({ types }: { types?: string[] }): FigmaNodeProxy[] {
    return this.findAll(({ type }) => !types || types.includes(type))
  }

  get mainComponent(): FigmaNodeProxy | null {
    const { scene, node, host } = this[LAYER]
    const component = scene.getNode(node.componentId ?? '')
    return component ? host.wrapNode(component.id) : null
  }

  /** The async form Figma requires in dynamic-page mode; same result as mainComponent. */
  async getMainComponentAsync(): Promise<FigmaNodeProxy | null> {
    return this.mainComponent
  }

  createInstance(): FigmaInstanceNode {
    const { scene, host } = this[LAYER]
    const component = requireType(
      this[LAYER],
      'COMPONENT',
      'createInstance() can only be called on components'
    )
    const instance = scene.createInstance(component.id, host.currentPageId)
    if (!instance) throw new Error('Failed to create instance')
    // `wrapNode` cannot know the node's type; this one just built an instance.
    return host.wrapNode(instance.id) as FigmaInstanceNode
  }

  /** Turns this instance into a frame that keeps its current content, like Figma's. */
  detachInstance(): FigmaFrameNode {
    const { [LAYER]: layer } = this
    requireType(this[LAYER], 'INSTANCE', 'detachInstance() can only be called on instances')
    layer.requireEditable()
    layer.scene.detachInstance(layer.id)
    // The node is a frame once detached, which `wrapNode` has no way to tell.
    return layer.host.wrapNode(layer.id) as FigmaFrameNode
  }

  /** Points this instance at another component, as Figma's swapComponent does. */
  swapComponent(component: FigmaNodeProxy): void {
    const { [LAYER]: layer } = this
    requireType(this[LAYER], 'INSTANCE', 'swapComponent() can only be called on instances')
    const target = layer.scene.getNode(component[LAYER].id)
    if (target?.type !== 'COMPONENT') throw new Error('swapComponent() needs a component')
    layer.requireEditable()
    layer.scene.swapInstanceComponent(layer.id, target.id)
  }

  toJSON(maxDepth?: number, currentDepth = 0): Record<string, unknown> {
    const { scene, id } = this[LAYER]
    return layerJSON(scene, id, maxDepth, currentDepth)
  }

  toString(): string {
    const { type, name, id } = this[LAYER].node
    return `[${type} "${name}" ${id}]`
  }

  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return this.toString()
  }
}

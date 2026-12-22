import { setInstanceOverride, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

import type { Fields, Props } from '../fields'
import type { TreeNode } from '../tree'
import { isRecord } from '../validation'
import { assignInstanceProperties } from './component-properties'
import { componentReference, type ComponentFinder } from './components'
import type { ElementReader } from './element'

/**
 * An instance is laid out like its component, but a size written on it replaces how the
 * component is sized along that axis.
 */
function sizingFields(props: Props, layout: SceneNode['layoutMode']): Fields {
  if (layout === 'NONE') return {}
  const sizing = (size: unknown): SceneNode['primaryAxisSizing'] | undefined => {
    if (typeof size === 'number') return 'FIXED'
    return size === 'hug' || size === 'fill' ? 'HUG' : undefined
  }
  const width = sizing(props.w)
  const height = sizing(props.h)
  const [primary, counter] = layout === 'HORIZONTAL' ? [width, height] : [height, width]
  return {
    ...(primary && { primaryAxisSizing: primary }),
    ...(counter && { counterAxisSizing: counter })
  }
}

function findInside(graph: SceneGraph, rootId: string, name: string): SceneNode | undefined {
  const root = graph.getNode(rootId)
  if (!root || root.name === name) return root
  for (const childId of root.childIds) {
    const found = findInside(graph, childId, name)
    if (found) return found
  }
  return undefined
}

/** Applies `overrides={{ 'Label:text': 'Hi' }}`: fields of layers inside, by layer name. */
function overrideInside(graph: SceneGraph, instance: SceneNode, overrides: unknown): void {
  if (!isRecord(overrides)) return
  for (const [target, value] of Object.entries(overrides)) {
    const colon = target.indexOf(':')
    if (colon === -1) continue
    const layer = findInside(graph, instance.id, target.slice(0, colon))
    const field = target.slice(colon + 1)
    if (!layer || !(field in layer)) continue
    graph.updateNode(layer.id, { [field]: value })
    setInstanceOverride(instance.instanceOverrides, instance.id, layer.id, field, value)
    graph.updateNode(instance.id, { instanceOverrides: instance.instanceOverrides })
  }
}

/** Draws an `<Instance>`, or a group's item, of a component that exists in the document. */
export function renderInstance(
  graph: SceneGraph,
  reader: ElementReader,
  components: ComponentFinder,
  tree: TreeNode,
  parentId: string
): SceneNode {
  const { fields, bindings, props } = reader.read(tree, 'INSTANCE', parentId)
  const component = components.find(props)
  if (!component) {
    const reference = componentReference(props)
    const isNamed = typeof reference === 'string' || typeof reference === 'number'
    throw new Error(`<Instance> component not found: ${isNamed ? reference : ''}`)
  }
  Object.assign(fields, sizingFields(props, fields.layoutMode ?? component.layoutMode))
  const instance =
    graph.createInstance(component.id, parentId, fields) ?? graph.createNode('FRAME', parentId)
  try {
    for (const [field, value] of Object.entries(fields))
      setInstanceOverride(instance.instanceOverrides, instance.id, instance.id, field, value)
    graph.updateNode(instance.id, { instanceOverrides: instance.instanceOverrides })
    for (const [field, variableId] of Object.entries(bindings))
      graph.bindVariable(instance.id, field, variableId)
    overrideInside(graph, instance, tree.props.overrides)
    assignInstanceProperties(graph, instance, props)
  } catch (error) {
    // Half an instance would look like the component with the wrong values.
    graph.deleteNode(instance.id)
    throw error
  }
  return instance
}

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { populateInstanceChildren } from '@kalka/scene-graph/instances'

import type { PenNode } from './document'
import { axisSizing } from './layout'
import { fillFields, lookFields, type LayerFields } from './paint'
import { parseSize } from './size'
import type { PenVariables } from './variables'

type Layer = Readonly<SceneNode>

/** The width and the height of a layout, from its fields named for axes. */
function sidesOf({ layoutMode, primaryAxisSizing, counterAxisSizing }: Layer) {
  return layoutMode === 'HORIZONTAL'
    ? { width: primaryAxisSizing, height: counterAxisSizing }
    : { width: counterAxisSizing, height: primaryAxisSizing }
}

/** The layout an instance has from its component, but for the parts its own node sets. */
function inheritedLayout(node: PenNode, instance: Layer, component: Layer): LayerFields {
  const { layoutMode, primaryAxisAlign, counterAxisAlign } = component
  const own = sidesOf(instance)
  const given = sidesOf(component)
  const width = node.width === undefined ? given.width : own.width
  const height = node.height === undefined ? given.height : own.height
  const fields: LayerFields = {
    layoutMode,
    primaryAxisAlign,
    counterAxisAlign,
    ...axisSizing(layoutMode === 'HORIZONTAL' ? layoutMode : 'VERTICAL', width, height)
  }
  if (node.gap === undefined) fields.itemSpacing = component.itemSpacing
  if (node.clip === undefined) fields.clipsContent = component.clipsContent
  if (node.padding === undefined) {
    const { paddingTop, paddingRight, paddingBottom, paddingLeft } = component
    Object.assign(fields, { paddingTop, paddingRight, paddingBottom, paddingLeft })
  }
  return fields
}

/** Writes what an instance has from its component: its link, size, layout and look. */
export function inheritComponent(
  graph: SceneGraph,
  node: PenNode,
  source: PenNode | undefined,
  variables: PenVariables
): void {
  const instance = graph.getNode(node.id)
  if (!instance || !node.ref) return
  const component = graph.getNode(node.ref)
  const fields: LayerFields = { componentId: node.ref }
  if (component) {
    if (node.width === undefined) fields.width = component.width
    if (node.height === undefined) fields.height = component.height
    if (node.layout === undefined) Object.assign(fields, inheritedLayout(node, instance, component))
    if (source) {
      const { boundVariables, ...look } = lookFields(
        {
          fill: node.fill === undefined ? source.fill : undefined,
          stroke: node.stroke === undefined ? source.stroke : undefined,
          effect: node.effect === undefined ? source.effect : undefined,
          cornerRadius: node.cornerRadius === undefined ? source.cornerRadius : undefined
        },
        variables
      )
      Object.assign(fields, look)
      fields.boundVariables = { ...instance.boundVariables, ...boundVariables }
    }
  }
  graph.setNodeFieldsRaw(instance.id, fields)
}

/** Fills every empty instance with its component's layers, and the instances among those too. */
export function populateInstances(graph: SceneGraph): void {
  // Layers added on the way are visited in turn, so nested instances need no second look.
  for (const { id, type, componentId, childIds } of graph.getAllNodes())
    if (type === 'INSTANCE' && componentId && childIds.length === 0)
      populateInstanceChildren(graph, id, componentId)
}

function* layersInside(graph: SceneGraph, id: string, depth = Infinity): Generator<Layer> {
  if (depth === 0) return
  for (const childId of graph.getNode(id)?.childIds ?? []) {
    const child = graph.getNode(childId)
    if (!child) continue
    yield child
    yield* layersInside(graph, childId, depth - 1)
  }
}

/** How deep a layer may be to be known by its name. */
const NAMED_DEPTH = 3

/** An instance's copy of a component's layer: linked to it, or else the only one alike by name. */
export function findCopy(graph: SceneGraph, instanceId: string, layerId: string) {
  for (const layer of layersInside(graph, instanceId))
    if (layer.componentId === layerId) return layer
  const original = graph.getNode(layerId)
  if (!original) return undefined
  const alike = [...layersInside(graph, instanceId, NAMED_DEPTH)].filter(
    ({ name, type }) => name === original.name && type === original.type
  )
  return alike.length === 1 ? alike[0] : undefined
}

/** What a `ref` changes in one of the layers its instance holds. */
export function overrideFields(
  layer: Layer,
  { fill, content, x, y, enabled, width, height, rotation, name }: Partial<PenNode>,
  variables: PenVariables
): LayerFields {
  const fields: LayerFields = {}
  if (fill !== undefined) {
    const { fills, boundVariables } = fillFields(fill, variables)
    fields.fills = fills
    fields.boundVariables = { ...layer.boundVariables, ...boundVariables }
  }
  if (content !== undefined) fields.text = content
  if (x !== undefined) fields.x = x
  if (y !== undefined) fields.y = y
  if (enabled !== undefined) fields.visible = enabled
  if (width !== undefined) fields.width = parseSize(width, layer.width, variables).value
  if (height !== undefined) fields.height = parseSize(height, layer.height, variables).value
  if (rotation !== undefined) fields.rotation = rotation
  if (name !== undefined) fields.name = name
  return fields
}

/** The size a side is taken to have only by default, so its component's larger one is used. */
const DEFAULT_SIDE = 100

/** Gives instances the size of their components, and the place in a layout those fill. */
export function matchComponentSizes(graph: SceneGraph): void {
  for (const { id, type, componentId, width, height } of graph.getAllNodes()) {
    const component = type === 'INSTANCE' && componentId && graph.getNode(componentId)
    if (!component) continue
    const fields: LayerFields = {}
    if (width <= DEFAULT_SIDE && component.width > DEFAULT_SIDE) fields.width = component.width
    if (height <= DEFAULT_SIDE && component.height > DEFAULT_SIDE) fields.height = component.height
    if (component.layoutGrow > 0) fields.layoutGrow = component.layoutGrow
    if (component.layoutAlignSelf !== 'AUTO') fields.layoutAlignSelf = component.layoutAlignSelf
    graph.setNodeFieldsRaw(id, fields)
  }
}

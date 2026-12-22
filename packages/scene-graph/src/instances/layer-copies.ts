import type { SceneGraph, SceneNode } from '../'
import { cloneNodeProps, type NodeCloneMode } from '../copy'
import { scaleNodeChanges } from '../scaling/node'
import { scaleVariableBindingUnits } from '../variables/units'

/**
 * A component's layer with the measures it has in an instance of another scale. The Scale tool
 * multiplies what is in an instance, and the component stays as it is.
 */
export function layerAtScale(layer: SceneNode, componentScale: number): SceneNode {
  const factor = componentScale / layer.componentScale
  if (factor === 1) return layer
  if (!(factor > 0 && factor < Infinity)) throw new Error('Invalid component coordinate scale')
  return {
    ...layer,
    ...scaleNodeChanges(layer, factor, true),
    ...scaleVariableBindingUnits(layer, factor)
  }
}

/** The scale of a layer's copy, when the copy of its parent has one of its own. */
export function copyScale(layer: SceneNode, parent: SceneNode, parentCopy: SceneNode): number {
  return (layer.componentScale * parentCopy.componentScale) / parent.componentScale
}

/** Whether layers of `source` put in `target` would be in `source` too, and so on without end. */
export function wouldNest(graph: SceneGraph, source: SceneNode, target: SceneNode): boolean {
  return source.id === target.id || graph.isDescendant(target.id, source.id)
}

/** Copies one layer into a parent, without the layers in it. The copy points at the layer. */
export function copyLayer(
  graph: SceneGraph,
  layer: SceneNode,
  parent: SceneNode,
  parentCopy: SceneNode,
  mode?: NodeCloneMode
): SceneNode {
  const componentScale = copyScale(layer, parent, parentCopy)
  const props = cloneNodeProps(layerAtScale(layer, componentScale), layer.id, mode)
  return graph.createNode(layer.type, parentCopy.id, { ...props, componentScale })
}

/** Copies all the layers in one parent into another, as when an instance is made. */
export function copyLayersInto(
  graph: SceneGraph,
  parentId: string,
  copyId: string,
  mode?: NodeCloneMode
): void {
  const parent = graph.getNode(parentId)
  const parentCopy = graph.getNode(copyId)
  if (!parent || !parentCopy || wouldNest(graph, parent, parentCopy)) return
  for (const id of parent.childIds) {
    const layer = graph.getNode(id)
    if (!layer) continue
    const copy = copyLayer(graph, layer, parent, parentCopy, mode)
    if (layer.childIds.length > 0) copyLayersInto(graph, id, copy.id, mode)
  }
}

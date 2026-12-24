import { omit } from 'es-toolkit/object'

import type { SceneGraph } from '../index'
import { setInstanceOverride, sourceLayerId } from '../instance-overrides'
import { copyLayersInto } from '../instances/layer-copies'
import { followMainComponent } from '../instances/standalone'
import { closestAround, isInstance, layersInside } from '../tree'
import type { SceneNode } from '../types'
import { ownsSlotContent, slotPropertyId } from './frames'

/**
 * Whether layers can be added to a parent, moved in it or removed from it. They can when it is
 * `free`: in no instance, or part of a component. An instance has the layers of its component, so
 * in one it is `locked`, except in a `slot`.
 */
export type SlotScope =
  | { kind: 'free' }
  | { kind: 'slot'; frame: SceneNode; instance: SceneNode; propertyId: string }
  | { kind: 'locked'; instance: SceneNode }

type InstanceSlot = Extract<SlotScope, { kind: 'slot' }>

export function slotScope(graph: SceneGraph, parentId: string): SlotScope {
  const holder = graph.closest(parentId, (node) => isInstance(node) || !!slotPropertyId(node))
  if (!holder) return { kind: 'free' }
  const propertyId = slotPropertyId(holder)
  if (!propertyId) return { kind: 'locked', instance: holder }
  // The frame of a slot in the component itself is a frame like any other.
  const instance = closestAround(graph, holder, isInstance)
  return instance ? { kind: 'slot', frame: holder, instance, propertyId } : { kind: 'free' }
}

/** Hands an instance the changes that the one around it made to its layers. */
function takeOverrides(graph: SceneGraph, from: SceneNode, to: SceneNode): void {
  const { descendants } = from.instanceOverrides
  for (const { id } of layersInside(graph, to)) {
    // What the layer copies was noted for a swap, and is read from the instance around it.
    for (const [field, value] of descendants.get(id) ?? [])
      if (field !== 'sourceComponentId')
        setInstanceOverride(to.instanceOverrides, to.id, id, field, value)
    descendants.delete(id)
  }
  graph.updateNode(to.id, { instanceOverrides: to.instanceOverrides })
}

/**
 * Gives an instance the layers in its slot, as Figma does when one is first edited. They stay as
 * they are, but no longer follow the component. The instance needn't note their changes anymore:
 * a layer has its own values, and an instance in the slot notes what is inside it.
 */
export function claimSlotContent(
  graph: SceneGraph,
  { frame, instance, propertyId }: InstanceSlot
): void {
  if (ownsSlotContent(graph, frame, propertyId)) return
  const { instanceOverrides } = instance
  for (const layer of layersInside(graph, frame, (inner) => !isInstance(inner))) {
    instanceOverrides.descendants.delete(layer.id)
    if (isInstance(layer)) {
      takeOverrides(graph, instance, layer)
      followMainComponent(graph, layer)
    } else graph.updateNode(layer.id, { componentId: null })
  }
  graph.updateNode(instance.id, {
    instanceOverrides,
    componentPropertyAssignments: { ...instance.componentPropertyAssignments, [propertyId]: '' }
  })
}

function deleteLayersIn(graph: SceneGraph, { childIds }: SceneNode): void {
  for (const id of Array.from(childIds)) graph.deleteNode(id)
}

/** Puts back in a slot what the component has there, and gives it up to the component. */
export function resetSlotContent(
  graph: SceneGraph,
  { frame, instance, propertyId }: InstanceSlot
): void {
  deleteLayersIn(graph, frame)
  graph.updateNode(instance.id, {
    componentPropertyAssignments: omit(instance.componentPropertyAssignments, [propertyId])
  })
  const sourceId = sourceLayerId(instance, frame)
  if (sourceId && graph.hasNode(sourceId)) copyLayersInto(graph, sourceId, frame.id)
}

/** Empties a slot, which the instance then owns, or the component would fill it again. */
export function clearSlotContent(graph: SceneGraph, slot: InstanceSlot): void {
  claimSlotContent(graph, slot)
  deleteLayersIn(graph, slot.frame)
}

import { omit } from 'es-toolkit/object'

import type { SceneGraph } from '../index'
import { instanceMainComponent } from '../instances/main-component'
import { closestAround, isInstance, layersInside, parentOf } from '../tree'
import type { SceneNode } from '../types'

/**
 * A slot is a frame in a component that its instances can fill with layers of their own. The frame
 * points at a property of the component, and an instance that assigns the property, to anything,
 * owns what is in its copy of the frame.
 */
export function slotPropertyId({
  componentPropertyReferences
}: Pick<SceneNode, 'componentPropertyReferences'>): string | undefined {
  return componentPropertyReferences.find(({ field }) => field === 'SLOT_CONTENT')?.propertyId
}

function isSlot(node: SceneNode): boolean {
  return Boolean(slotPropertyId(node))
}

function assigns({ componentPropertyAssignments }: SceneNode, propertyId: string): boolean {
  return Object.hasOwn(componentPropertyAssignments, propertyId)
}

/** Whether the layers in a slot are the instance's own, which leaves them out of its syncs. */
export function ownsSlotContent(
  graph: SceneGraph,
  node: SceneNode,
  propertyId = slotPropertyId(node)
): boolean {
  if (!propertyId) return false
  const instance = closestAround(graph, node, isInstance)
  return instance !== undefined && assigns(instance, propertyId)
}

/** An instance's layers but for those in its slots and in the instances inside it. */
function layersOfInstance(graph: SceneGraph, instance: SceneNode): SceneNode[] {
  return layersInside(graph, instance, (layer) => !isSlot(layer) && !isInstance(layer))
}

/** The slots of an instance, but for those of the instances inside it. */
export function instanceSlotFrames(graph: SceneGraph, instance: SceneNode): SceneNode[] {
  return layersOfInstance(graph, instance).filter(isSlot)
}

function nestedInstances(graph: SceneGraph, instance: SceneNode): SceneNode[] {
  return layersOfInstance(graph, instance).filter((layer) => isInstance(layer) && !isSlot(layer))
}

/** What a slot is called in the component, or in the set that the component is a variant of. */
function slotName(graph: SceneGraph, instance: SceneNode, propertyId: string): string | undefined {
  const component = instanceMainComponent(graph, instance)
  const set = component && parentOf(graph, component)
  const definitions = [component, set].flatMap((owner) => owner?.componentPropertyDefinitions ?? [])
  return definitions.find(({ id, type }) => id === propertyId && type === 'SLOT')?.name
}

/** The layers of a slot, put aside while the instance is made again from another component. */
interface ParkedSlot {
  /** The names that lead to the slot's instance through those around it. */
  path: string[]
  name: string
  layerIds: string[]
}

export interface ParkedSlotContent {
  slots: ParkedSlot[]
  /** The slots that the instance itself assigned, whose assignments go with its component. */
  propertyIds: string[]
}

interface FoundSlot {
  frame: SceneNode
  propertyId: string
  owner: SceneNode
  path: string[]
}

/** The slots that an instance and those inside it own the layers of, the innermost first. */
function ownedSlots(graph: SceneGraph, owner: SceneNode, path: string[] = []): FoundSlot[] {
  const inner = nestedInstances(graph, owner).flatMap((instance) =>
    ownedSlots(graph, instance, [...path, instance.name])
  )
  const own = instanceSlotFrames(graph, owner).flatMap((frame) => {
    const propertyId = slotPropertyId(frame)
    return propertyId && assigns(owner, propertyId) ? [{ frame, propertyId, owner, path }] : []
  })
  return [...inner, ...own]
}

/**
 * Puts aside the layers that the instance holds in slots, its own and those of the instances in
 * it. They wait right in the instance, for `restoreOwnedSlotContent` once it has another
 * component. As in Figma, they come back in the slots that have the same names.
 */
export function detachOwnedSlotContent(graph: SceneGraph, instance: SceneNode): ParkedSlotContent {
  const parked = new Map<string, ParkedSlot>()
  const propertyIds: string[] = []
  for (const { frame, propertyId, owner, path } of ownedSlots(graph, instance)) {
    if (owner.id === instance.id) propertyIds.push(propertyId)
    const name = slotName(graph, owner, propertyId)
    const key = JSON.stringify([path, name])
    // Nothing tells two slots of the same name apart, so the first one keeps its layers.
    if (!name || parked.has(key)) continue
    const layerIds = Array.from(frame.childIds)
    for (const id of layerIds) graph.reorderChild(id, instance.id, instance.childIds.length)
    parked.set(key, { path, name, layerIds })
  }
  return { slots: Array.from(parked.values()), propertyIds }
}

/** The slot that takes parked layers, if it isn't filled yet. */
function slotFor(
  graph: SceneGraph,
  instance: SceneNode,
  { path, name }: ParkedSlot
): Omit<FoundSlot, 'path'> | undefined {
  const owner = path.reduce<SceneNode | undefined>(
    (around, step) => around && nestedInstances(graph, around).find((inner) => inner.name === step),
    instance
  )
  if (!owner) return undefined
  for (const frame of instanceSlotFrames(graph, owner)) {
    const propertyId = slotPropertyId(frame)
    if (!propertyId || slotName(graph, owner, propertyId) !== name) continue
    return assigns(owner, propertyId) ? undefined : { frame, propertyId, owner }
  }
  return undefined
}

/** Puts parked layers back in the slots they fit, and deletes those that fit none. */
export function restoreOwnedSlotContent(
  graph: SceneGraph,
  instance: SceneNode,
  { slots, propertyIds }: ParkedSlotContent
): void {
  if (propertyIds.length > 0) {
    graph.updateNode(instance.id, {
      componentPropertyAssignments: omit(instance.componentPropertyAssignments, propertyIds)
    })
  }
  for (const parked of slots) {
    const slot = slotFor(graph, instance, parked)
    if (!slot) {
      for (const id of parked.layerIds) graph.deleteNode(id)
      continue
    }
    const { frame, propertyId, owner } = slot
    for (const id of Array.from(frame.childIds)) graph.deleteNode(id)
    parked.layerIds.forEach((id, index) => graph.reorderChild(id, frame.id, index))
    graph.updateNode(owner.id, {
      componentPropertyAssignments: { ...owner.componentPropertyAssignments, [propertyId]: '' }
    })
  }
}

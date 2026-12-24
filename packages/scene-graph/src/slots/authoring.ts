import type { SceneGraph } from '../index'
import { closestAround } from '../tree'
import type { ComponentPropertyDefinition, SceneNode, SlotSettings } from '../types'
import { slotPropertyId } from './frames'

/** How a new slot is set: it takes any number of layers, of any kind. */
export const DEFAULT_SLOT_SETTINGS: SlotSettings = {
  allowPreferredValuesOnly: false,
  displayEmptyByDefault: false,
  stretchChildOnInsert: false
}

/**
 * The component that a layer is part of, which none is when it is in an instance, even within a
 * component that the instance shows inside its own.
 */
export function slotOwner(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  const holder = closestAround(
    graph,
    node,
    (around) =>
      around.type === 'INSTANCE' || (around.type === 'COMPONENT' && !isInstanceCopy(graph, around))
  )
  return holder?.type === 'COMPONENT' ? holder : undefined
}

/**
 * Makes plain frames of the slots in a copied tree: a slot belongs to the frame it was made of.
 * It stays with a copied component that defines it, and with a frame cut and pasted back, which
 * no other layer of the component has taken over.
 */
export function releaseCopiedSlots(graph: SceneGraph, copyId: string): void {
  const visit = (node: SceneNode) => {
    const propertyId = slotPropertyId(node)
    if (propertyId && !isOnlySlot(graph, node, propertyId)) {
      const kept = node.componentPropertyReferences.filter(({ field }) => field !== 'SLOT_CONTENT')
      graph.updateNode(node.id, { componentPropertyReferences: kept })
    }
    if (node.type !== 'INSTANCE') graph.getChildren(node.id).forEach(visit)
  }
  const copy = graph.getNode(copyId)
  if (copy) visit(copy)
}

const definesSlot = (node: SceneNode, propertyId: string): boolean =>
  node.componentPropertyDefinitions.some(({ id }) => id === propertyId)

/**
 * The component around a layer that has a slot, one its set defines included. The component may
 * hold others, which do not know the slot.
 */
function slotDefiner(graph: SceneGraph, node: SceneNode, slot: string): SceneNode | undefined {
  const owner = slotOwner(graph, node)
  const set = owner && graph.getNode(owner.parentId ?? '')
  const known = [owner, set?.type === 'COMPONENT_SET' ? set : owner]
  if (!owner || known.some((around) => around && definesSlot(around, slot))) return owner
  return slotDefiner(graph, owner, slot)
}

/** Whether a layer is the one its component has for a slot. */
function isOnlySlot(graph: SceneGraph, node: SceneNode, propertyId: string): boolean {
  const owner = slotDefiner(graph, node, propertyId)
  const hasOther = (parent: SceneNode): boolean =>
    graph
      .getChildren(parent.id)
      .some(
        (child) =>
          (child.id !== node.id && slotPropertyId(child) === propertyId) ||
          (child.type !== 'INSTANCE' && !definesSlot(child, propertyId) && hasOther(child))
      )
  return !!owner && !hasOther(owner)
}

export function canCreateSlot(graph: SceneGraph, node: SceneNode): boolean {
  if (node.type !== 'FRAME' || slotPropertyId(node)) return false
  return slotOwner(graph, node) !== undefined
}

/** The name, with the first number from 2 that makes it one that no property has. */
function unusedName({ componentPropertyDefinitions }: SceneNode, name: string): string {
  const used = new Set(componentPropertyDefinitions.map((definition) => definition.name))
  let unused = name
  for (let number = 2; used.has(unused); number++) unused = `${name} ${number}`
  return unused
}

/**
 * Gives a component made again from an instance the slot property a layer of it holds the content
 * of. Its settings went with the component.
 */
export function defineMissingSlot(graph: SceneGraph, componentId: string, layer: SceneNode): void {
  const definitions = graph.getNode(componentId)?.componentPropertyDefinitions
  const id = slotPropertyId(layer)
  if (!id || !definitions || definitions.some((definition) => definition.id === id)) return
  const slot = { id, name: layer.name, type: 'SLOT', defaultValue: '' } as const
  graph.updateNode(componentId, {
    componentPropertyDefinitions: [...definitions, { ...slot, preferredValues: [] }]
  })
}

/** Whether a component is what an instance around it shows of its own component. */
function isInstanceCopy(graph: SceneGraph, { componentId, parentId }: SceneNode): boolean {
  return !!componentId && !!parentId && !!graph.closest(parentId, ({ type }) => type === 'INSTANCE')
}

/**
 * Makes a frame of a component a slot, under a new property that takes the frame's name. Its
 * instances have the slot once they sync. Returns null for a frame that can't be one.
 */
export function createSlotProperty(
  graph: SceneGraph,
  frameId: string,
  id: string
): ComponentPropertyDefinition | null {
  const frame = graph.getNode(frameId)
  const component = frame && canCreateSlot(graph, frame) ? slotOwner(graph, frame) : undefined
  if (!component || !frame) return null
  const slot: ComponentPropertyDefinition = {
    id,
    name: unusedName(component, frame.name.trim() || 'Slot'),
    type: 'SLOT',
    defaultValue: '',
    preferredValues: [],
    slotSettings: { ...DEFAULT_SLOT_SETTINGS }
  }
  graph.updateNode(component.id, {
    componentPropertyDefinitions: component.componentPropertyDefinitions.concat(slot)
  })
  graph.updateNode(frame.id, {
    componentPropertyReferences: frame.componentPropertyReferences.concat({
      propertyId: id,
      field: 'SLOT_CONTENT'
    })
  })
  return slot
}

/** What can be changed in a slot after it is made. */
export type SlotPropertyPatch = Partial<
  Pick<ComponentPropertyDefinition, 'name' | 'description' | 'preferredValues'>
> & { slotSettings?: Partial<SlotSettings> }

/** Changes a slot of the component or set `ownerId`. Returns whether it has that slot. */
export function updateSlotProperty(
  graph: SceneGraph,
  ownerId: string,
  propertyId: string,
  { slotSettings, ...patch }: SlotPropertyPatch
): boolean {
  const definitions = graph.getNode(ownerId)?.componentPropertyDefinitions ?? []
  const index = definitions.findIndex(({ id, type }) => id === propertyId && type === 'SLOT')
  if (index === -1) return false
  const slot = definitions[index]
  graph.updateNode(ownerId, {
    componentPropertyDefinitions: definitions.with(index, {
      ...slot,
      ...patch,
      slotSettings: { ...DEFAULT_SLOT_SETTINGS, ...slot.slotSettings, ...slotSettings }
    })
  })
  return true
}

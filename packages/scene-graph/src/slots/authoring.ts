import type { SceneGraph } from '../index'
import type { ComponentPropertyDefinition, SceneNode, SlotSettings } from '../types'
import { slotPropertyId } from './frames'

/** The settings a new slot starts with: no limits, any layer allowed. */
export const DEFAULT_SLOT_SETTINGS: SlotSettings = {
  allowPreferredValuesOnly: false,
  displayEmptyByDefault: false,
  stretchChildOnInsert: false
}

/**
 * The main component a layer belongs to, which defines the slots inside it. Layers of an
 * instance are not authored there, so a layer under an instance has none, and neither has one in
 * the instance's copy of a component drawn inside its own.
 */
export function slotOwner(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  let current = node.parentId ? graph.getNode(node.parentId) : undefined
  while (current && current.type !== 'CANVAS') {
    if (current.type === 'COMPONENT' && !isInstanceCopy(graph, current)) return current
    if (current.type === 'INSTANCE') return undefined
    current = current.parentId ? graph.getNode(current.parentId) : undefined
  }
  return undefined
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

/** Whether a frame inside a main component can become a slot. */
export function canCreateSlot(graph: SceneGraph, node: SceneNode): boolean {
  return node.type === 'FRAME' && !slotPropertyId(node) && !!slotOwner(graph, node)
}

function uniqueSlotName(owner: SceneNode, base: string): string {
  const taken = new Set(owner.componentPropertyDefinitions.map((definition) => definition.name))
  if (!taken.has(base)) return base
  let index = 2
  while (taken.has(`${base} ${index}`)) index++
  return `${base} ${index}`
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
 * Make a frame of a main component a slot: define a SLOT property, named after the frame, on
 * the component and bind the frame's children to it. Instances pick up the slot on their next
 * sync.
 */
export function createSlotProperty(
  graph: SceneGraph,
  frameId: string,
  id: string
): ComponentPropertyDefinition | null {
  const frame = graph.getNode(frameId)
  const owner = frame && canCreateSlot(graph, frame) ? slotOwner(graph, frame) : undefined
  if (!frame || !owner) return null
  const definition: ComponentPropertyDefinition = {
    id,
    name: uniqueSlotName(owner, frame.name.trim() || 'Slot'),
    type: 'SLOT',
    defaultValue: '',
    preferredValues: [],
    slotSettings: { ...DEFAULT_SLOT_SETTINGS }
  }
  graph.updateNode(owner.id, {
    componentPropertyDefinitions: [...owner.componentPropertyDefinitions, definition]
  })
  graph.updateNode(frame.id, {
    componentPropertyReferences: [
      ...frame.componentPropertyReferences,
      { propertyId: id, field: 'SLOT_CONTENT' }
    ]
  })
  return definition
}

/** What a slot's settings panel can change. */
export type SlotPropertyPatch = Partial<
  Pick<ComponentPropertyDefinition, 'name' | 'description' | 'preferredValues'>
> & { slotSettings?: Partial<SlotSettings> }

/** Change a slot property's name, description, preferred components, or limits. */
export function updateSlotProperty(
  graph: SceneGraph,
  ownerId: string,
  propertyId: string,
  patch: SlotPropertyPatch
): boolean {
  const owner = graph.getNode(ownerId)
  const current = owner?.componentPropertyDefinitions.find(
    (definition) => definition.id === propertyId && definition.type === 'SLOT'
  )
  if (!owner || !current) return false
  const { slotSettings, ...fields } = patch
  const next: ComponentPropertyDefinition = {
    ...current,
    ...fields,
    slotSettings: { ...DEFAULT_SLOT_SETTINGS, ...current.slotSettings, ...slotSettings }
  }
  graph.updateNode(owner.id, {
    componentPropertyDefinitions: owner.componentPropertyDefinitions.map((definition) =>
      definition.id === propertyId ? next : definition
    )
  })
  return true
}

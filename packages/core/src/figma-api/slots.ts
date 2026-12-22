import {
  createComponentPropertyId,
  DEFAULT_SLOT_SETTINGS,
  claimSlotContent,
  componentPropertyDefinitions,
  createSlotProperty,
  resetSlotContent,
  slotLimitViolations,
  slotPropertyId,
  slotScope,
  type ComponentPropertyType,
  type SceneGraph,
  type SlotLimitViolation,
  type SlotSettings
} from '@kalka/scene-graph'

import type { LayerHandle } from './layer'
import type { MethodTable, PropertyTable } from './property'
import type { FigmaNodeProxy } from './proxy'

/** Figma's slot limits, where an unset count reads as null. */
export interface FigmaSlotSettings {
  stretchChildOnInsert?: boolean
  displayEmptyByDefault?: boolean
  minChildren?: number | null
  maxChildren?: number | null
  allowPreferredValuesOnly?: boolean
}

/** A count after a Figma change: null clears it, undefined keeps the current one. */
function count(change: number | null | undefined, current: number | undefined) {
  return change === null ? undefined : (change ?? current)
}

/** Apply Figma slot settings to a definition's own. */
export function mergeSlotSettings(
  current: SlotSettings | undefined,
  changes: FigmaSlotSettings
): SlotSettings {
  const base = { ...DEFAULT_SLOT_SETTINGS, ...current }
  const next: SlotSettings = {
    stretchChildOnInsert: changes.stretchChildOnInsert ?? base.stretchChildOnInsert,
    displayEmptyByDefault: changes.displayEmptyByDefault ?? base.displayEmptyByDefault,
    allowPreferredValuesOnly: changes.allowPreferredValuesOnly ?? base.allowPreferredValuesOnly
  }
  const minChildren = count(changes.minChildren, base.minChildren)
  const maxChildren = count(changes.maxChildren, base.maxChildren)
  if (minChildren !== undefined) next.minChildren = minChildren
  if (maxChildren !== undefined) next.maxChildren = maxChildren
  return next
}

export function figmaSlotSettings(settings: SlotSettings): FigmaSlotSettings {
  return {
    ...settings,
    minChildren: settings.minChildren ?? null,
    maxChildren: settings.maxChildren ?? null
  }
}

export function assertSlotSettings(
  type: ComponentPropertyType,
  settings: FigmaSlotSettings | undefined
): void {
  if (settings && type !== 'SLOT')
    throw new Error("slotSettings is only supported for 'SLOT' properties")
}

/**
 * Ready a move of `childId` into `parentId` the way Figma's appendChild does: the locked part
 * of an instance refuses it, and a slot on either side becomes the instance's own content.
 */
export function prepareSlotMove(
  g: SceneGraph,
  parentId: string,
  childId: string,
  method: 'appendChild' | 'insertChild'
): void {
  const target = slotScope(g, parentId)
  if (target.kind === 'locked')
    throw new Error(
      `in ${method}: Cannot move node. New parent is an instance or is inside of an instance`
    )
  const sourceParentId = g.getNode(childId)?.parentId
  const source = sourceParentId ? slotScope(g, sourceParentId) : undefined
  if (target.kind === 'slot') claimSlotContent(g, target)
  if (source?.kind === 'slot') claimSlotContent(g, source)
}

/**
 * Ready removing a layer the way Figma's remove() does: the locked part of an instance,
 * slot frames included, refuses it, and slot content becomes the instance's own first.
 */
export function prepareSlotRemoval(g: SceneGraph, nodeId: string): void {
  const parentId = g.getNode(nodeId)?.parentId
  if (!parentId) return
  const scope = slotScope(g, parentId)
  if (scope.kind === 'locked') throw new Error('in remove: Removing this node is not allowed')
  if (scope.kind === 'slot') claimSlotContent(g, scope)
}

/** The slot of an instance a layer is the frame of. */
function instanceSlot({ scene, id }: LayerHandle) {
  const scope = slotScope(scene, id)
  return scope.kind === 'slot' && scope.frame.id === id ? scope : undefined
}

/** What Figma's `SlotNode` adds. */
export const slotProperties = {
  // Figma measures limits only where an instance shows the slot; a main component's slot
  // reports none.
  limitViolations: {
    get(layer): SlotLimitViolation[] {
      const slot = instanceSlot(layer)
      if (!slot) return []
      const { scene } = layer
      const definition = componentPropertyDefinitions(scene, slot.instance).find(
        ({ id }) => id === slot.propertyId
      )
      if (!definition) return []
      return slotLimitViolations(scene, definition, scene.getChildren(slot.frame.id))
    }
  }
} satisfies PropertyTable

export const slotMethods = {
  /**
   * `ComponentNode.createSlot`: Figma appends a 100×100 frame named Slot, Slot 2, … and a SLOT
   * property of that name.
   */
  createSlot(layer): FigmaNodeProxy {
    const { scene, node: component } = layer
    if (component.type !== 'COMPONENT') {
      throw new Error('createSlot() can only be called on components')
    }
    layer.requireEditable()
    const frame = scene.createNode('FRAME', component.id, { name: 'Slot' })
    const property = createSlotProperty(scene, frame.id, createComponentPropertyId())
    if (!property) throw new Error('Failed to create slot')
    scene.updateNode(frame.id, { name: property.name })
    return layer.host.wrapNode(frame.id)
  },
  /** `SlotNode.resetSlot`: shows the component's default content again. */
  resetSlot(layer): void {
    if (!slotPropertyId(layer.node)) throw new Error('resetSlot() can only be called on slots')
    layer.requireEditable()
    const slot = instanceSlot(layer)
    if (slot) resetSlotContent(layer.scene, slot)
  }
} satisfies MethodTable

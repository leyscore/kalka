import { isNil, mapValues, omitBy } from 'es-toolkit'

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

/** Figma's slot settings; a limit it reads as null is unset. */
export type FigmaSlotSettings = {
  [Name in keyof SlotSettings]?: Name extends SlotLimit ? number | null : SlotSettings[Name]
}

type SlotLimit = 'maxChildren' | 'minChildren'

/** Settings after a Figma change: null lifts a limit, and what is left out stays as it was. */
export function mergeSlotSettings(
  current: SlotSettings | undefined,
  changes: FigmaSlotSettings
): SlotSettings {
  const base: SlotSettings = { ...DEFAULT_SLOT_SETTINGS, ...current }
  const flags = mapValues(
    { stretchChildOnInsert: 0, displayEmptyByDefault: 0, allowPreferredValuesOnly: 0 },
    (_unset, name) => changes[name] ?? base[name]
  )
  const limits = mapValues({ minChildren: 0, maxChildren: 0 }, (_unset, name) =>
    changes[name] === undefined ? base[name] : (changes[name] ?? undefined)
  )
  return { ...flags, ...omitBy(limits, isNil) }
}

export const figmaSlotSettings = (settings: SlotSettings): FigmaSlotSettings => ({
  ...settings,
  minChildren: settings.minChildren ?? null,
  maxChildren: settings.maxChildren ?? null
})

export function assertSlotSettings(
  type: ComponentPropertyType,
  settings: FigmaSlotSettings | undefined
): void {
  if (!settings || type === 'SLOT') return
  throw new Error("slotSettings is only supported for 'SLOT' properties")
}

/**
 * Makes sure the children of a layer may change. Those a component gives its instances may not,
 * which `refusal` says; those of a slot become the instance's own first, as in Figma.
 */
function claimChildren(scene: SceneGraph, parentId: string, refusal: string | null): void {
  const scope = slotScope(scene, parentId)
  if (scope.kind === 'locked' && refusal) throw new Error(refusal)
  if (scope.kind === 'slot') claimSlotContent(scene, scope)
}

/** Readies moving a layer into another the way Figma's `appendChild` and `insertChild` do. */
export function prepareSlotMove(
  scene: SceneGraph,
  parentId: string,
  childId: string,
  method: 'appendChild' | 'insertChild'
): void {
  const reason = 'New parent is an instance or is inside of an instance'
  claimChildren(scene, parentId, `in ${method}: Cannot move node. ${reason}`)
  const left = scene.getNode(childId)?.parentId
  if (left) claimChildren(scene, left, null)
}

/** Readies removing a layer the way Figma's `remove` does; a slot's own frame stays too. */
export function prepareSlotRemoval(scene: SceneGraph, layerId: string): void {
  const parentId = scene.getNode(layerId)?.parentId
  if (parentId) claimChildren(scene, parentId, 'in remove: Removing this node is not allowed')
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

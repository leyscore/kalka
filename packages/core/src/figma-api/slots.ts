import { isNil, mapValues, omit, omitBy } from 'es-toolkit'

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
  type SceneNode,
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

const LIMITS = ['minChildren', 'maxChildren'] as const
type SlotLimit = (typeof LIMITS)[number]

/** Settings after a Figma change: null lifts a limit, and what is left out stays as it was. */
export function mergeSlotSettings(current: SlotSettings | undefined, changes: FigmaSlotSettings) {
  const kept = omitBy(changes, isNil) as Partial<SlotSettings>
  const lifted = LIMITS.filter((limit) => changes[limit] === null)
  return omit({ ...DEFAULT_SLOT_SETTINGS, ...current, ...kept }, lifted) as SlotSettings
}

/** Settings as scripts read them, where a limit that is not set is null. */
export const figmaSlotSettings = (settings: SlotSettings): FigmaSlotSettings => ({
  ...settings,
  ...mapValues({ minChildren: null, maxChildren: null }, (none, limit) => settings[limit] ?? none)
})

/** Refuses settings given for a property that is not a slot. */
export function assertSlotSettings(type: ComponentPropertyType, settings?: FigmaSlotSettings) {
  if (settings && type !== 'SLOT') {
    throw new Error("slotSettings is only supported for 'SLOT' properties")
  }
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

/** Readies writing new layers into `parentId`, which a `.fig` file could not hold otherwise. */
export function prepareSlotInsert(scene: SceneGraph, parentId: string): void {
  const reason = 'it is part of an instance, whose layers come from its component'
  const advice = 'Add them to a slot of the instance, or to the component'
  claimChildren(scene, parentId, `Can't add layers to "${parentId}": ${reason}. ${advice}`)
}

/** Readies moving a layer into another the way Figma's `appendChild` and `insertChild` do. */
export function prepareSlotMove(
  scene: SceneGraph,
  move: { child: string; into: string; by: 'appendChild' | 'insertChild' }
): void {
  const reason = 'New parent is an instance or is inside of an instance'
  claimChildren(scene, move.into, `in ${move.by}: Cannot move node. ${reason}`)
  const left = scene.getNode(move.child)?.parentId
  if (left)
    claimChildren(scene, left, `in ${move.by}: Cannot move node. Node is inside of an instance`)
}

/**
 * Readies putting layers into a new one, as `group` and `createComponentFromNode` do. Neither the
 * layers nor the place of the new one may be a component's inside an instance: the document could
 * not be written as a `.fig` file after.
 */
export function prepareSlotWrap(
  scene: SceneGraph,
  wrap: { layers: readonly string[]; into: string; by: string }
): void {
  const parents = new Set([wrap.into, ...wrap.layers.map((id) => scene.getNode(id)?.parentId)])
  const refusal = `in ${wrap.by}: Cannot move node. Node is inside of an instance`
  const locked = [...parents].some((id) => !!id && slotScope(scene, id).kind === 'locked')
  if (locked) throw new Error(refusal)
  for (const id of parents) if (id) claimChildren(scene, id, refusal)
}

/** The layer a copy of `node` goes in: beside it, or on `pageId` when an instance's layers are fixed. */
export function prepareSlotCopy(scene: SceneGraph, node: SceneNode, pageId: string): string {
  const { parentId } = node
  if (!parentId || slotScope(scene, parentId).kind === 'locked') return pageId
  claimChildren(scene, parentId, null)
  return parentId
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

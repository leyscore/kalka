import {
  canCreateSlot,
  createComponentPropertyId,
  createSlotProperty,
  removeComponentProperty,
  slotOwner,
  slotPropertyId,
  updateSlotProperty,
  type SceneNode,
  type SlotPropertyPatch
} from '@kalka/scene-graph'

import { ownLayers } from '#core/editor/components/authoring/context'
import { recordLayerFields } from '#core/editor/components/layer-fields'
import { wrapInAutoLayout } from '#core/editor/structure/auto-layout-wrap'
import type { EditorContext } from '#core/editor/types'

import { recordSubtreeEdit } from './history'

/**
 * Runs a change to a component's slots as one undo step. It covers the properties of the
 * component and the frames bound to them; instances follow those by themselves.
 */
function recordSlotEdit(
  ctx: EditorContext,
  label: string,
  layerIds: string[],
  change: () => void
): void {
  recordLayerFields(
    ctx,
    label,
    layerIds,
    ['componentPropertyDefinitions', 'componentPropertyReferences'],
    change
  )
}

export function createSlotAuthoringActions(ctx: EditorContext) {
  /** Makes a frame of a main component a slot. */
  function convertToSlot(frameId: string): string | null {
    const frame = ctx.graph.getNode(frameId)
    const owner = frame && canCreateSlot(ctx.graph, frame) ? slotOwner(ctx.graph, frame) : undefined
    if (!owner) return null
    const slotId = createComponentPropertyId()
    recordSlotEdit(ctx, 'Create slot', [owner.id, frameId], () =>
      createSlotProperty(ctx.graph, frameId, slotId)
    )
    return slotId
  }

  /**
   * Turns the selection into a slot, as Figma's Create slot does: a selected frame of a main
   * component becomes one; other layers are first wrapped in a new auto layout frame.
   */
  function createSlot(nodes: SceneNode[]): string | null {
    const [first, ...others] = nodes
    if (nodes.length === 0) return null
    if (others.length === 0 && canCreateSlot(ctx.graph, first)) return convertToSlot(first.id)
    if (!slotOwner(ctx.graph, first)) return null
    return ctx.undo.runBatch('Create slot', () => {
      const frameId = wrapInAutoLayout(ctx, nodes)
      if (!frameId) return null
      ctx.graph.updateNode(frameId, { name: 'Slot' })
      return convertToSlot(frameId)
    })
  }

  /** Changes a slot property's name, description, preferred components, or limits. */
  function updateSlot(ownerId: string, propertyId: string, patch: SlotPropertyPatch): void {
    recordSlotEdit(ctx, 'Edit slot', [ownerId], () =>
      updateSlotProperty(ctx.graph, ownerId, propertyId, patch)
    )
  }

  /**
   * Removes a slot property. Its frames become ordinary frames again, and the instances that had
   * their own content there go back to the component's.
   */
  function removeSlot(ownerId: string, propertyId: string): void {
    if (!ctx.graph.getNode(ownerId)) return
    const label = 'Remove slot'
    const frames = ownLayers(ctx.graph, ownerId).filter(
      (layer) => slotPropertyId(layer) === propertyId
    )
    const filled = ctx.graph
      .nodesOfType('INSTANCE')
      .filter(
        ({ componentId, componentPropertyAssignments }) =>
          componentId === ownerId && Object.hasOwn(componentPropertyAssignments, propertyId)
      )
    const remove = () => {
      removeComponentProperty(ctx.graph, ownerId, propertyId)
    }
    ctx.undo.runBatch(label, () =>
      recordSlotEdit(ctx, label, [ownerId, ...frames.map(({ id }) => id)], () => {
        if (filled.length === 0) return remove()
        recordSubtreeEdit(
          ctx,
          label,
          filled.map(({ id }) => id),
          remove
        )
      })
    )
  }

  return { createSlot, convertToSlot, updateSlot, removeSlot }
}

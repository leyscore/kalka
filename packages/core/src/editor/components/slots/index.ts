import {
  claimSlotContent,
  clearSlotContent,
  ownsSlotContent,
  resetSlotContent,
  slotScope,
  type SlotScope
} from '@kalka/scene-graph'

import { isClosedElement } from '#core/editor/page-elements/containers'
import type { EditorContext } from '#core/editor/types'

import { recordSubtreeEdit } from './history'

type InstanceSlot = Extract<SlotScope, { kind: 'slot' }>
type WithGraph = Pick<EditorContext, 'graph'>

/**
 * Readies the parents a structural edit touches. False when one is a locked part of an instance;
 * otherwise each slot still showing its component's content is claimed, so that the edit lands in
 * content the instance owns. Call it before the edit, inside its undo batch.
 */
export function prepareSlotEdits(ctx: EditorContext, parentIds: Iterable<string>): boolean {
  const scopes = Array.from(parentIds, (id) => slotScope(ctx.graph, id))
  if (scopes.some(({ kind }) => kind === 'locked')) return false
  for (const scope of scopes) {
    // Two parents can be in the same slot, which the first of them claims for both.
    if (scope.kind !== 'slot' || ownsSlotContent(ctx.graph, scope.frame, scope.propertyId)) continue
    recordSubtreeEdit(ctx, 'Edit slot', [scope.instance.id], () =>
      claimSlotContent(ctx.graph, scope)
    )
  }
  return true
}

/** Whether an instance keeps the layers in this parent from being added to or removed. */
export const isLockedByInstance = ({ graph }: WithGraph, parentId: string): boolean =>
  slotScope(graph, parentId).kind === 'locked'

/** Whether layers may come and go in this parent; a form field and a table only hold their own. */
export const acceptsChildren = (ctx: WithGraph, parentId: string): boolean =>
  !isLockedByInstance(ctx, parentId) && !isClosedElement(ctx.graph, parentId)

/** The parent itself, or the nearest one around it that takes layers. */
export function acceptingParent(ctx: WithGraph, parentId: string): string {
  const scope = slotScope(ctx.graph, parentId)
  const holder = scope.kind === 'locked' ? scope.instance.id : parentId
  const isClosed = holder !== parentId || isClosedElement(ctx.graph, parentId)
  const outside = isClosed ? ctx.graph.getNode(holder)?.parentId : null
  return outside ? acceptingParent(ctx, outside) : parentId
}

export function createSlotActions(ctx: EditorContext) {
  /** Changes what an instance has in a slot, if the frame is one. */
  function editSlot(
    label: string,
    frameId: string,
    change: (graph: EditorContext['graph'], slot: InstanceSlot) => void
  ): boolean {
    const scope = slotScope(ctx.graph, frameId)
    if (scope.kind !== 'slot' || scope.frame.id !== frameId) return false
    recordSubtreeEdit(ctx, label, [scope.instance.id], () => change(ctx.graph, scope))
    return true
  }

  /** Appends an instance of a component to the slot and selects it. */
  function addInstanceToSlot(frameId: string, componentId: string): string | null {
    if (ctx.graph.getNode(componentId)?.type !== 'COMPONENT') return null
    const label = 'Add instance'
    const selection = new Set(ctx.state.selectedIds)
    return ctx.undo.runBatch(label, () => {
      let added: string | undefined
      editSlot(label, frameId, (graph, slot) => {
        claimSlotContent(graph, slot)
        added = graph.createInstance(componentId, frameId)?.id
      })
      if (!added) return null
      // Undo removes the new instance, so it must not stay selected.
      const select = (ids: Iterable<string>) => () => ctx.setSelectedIds(new Set(ids))
      ctx.undo.execute({ label, forward: select([added]), inverse: select(selection) })
      return added
    })
  }

  return {
    resetSlot: (frameId: string) => void editSlot('Reset slot', frameId, resetSlotContent),
    clearSlot: (frameId: string) =>
      void editSlot('Delete slot contents', frameId, clearSlotContent),
    addInstanceToSlot
  }
}

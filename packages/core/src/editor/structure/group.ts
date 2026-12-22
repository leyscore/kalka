import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { prepareSlotEdits } from '#core/editor/components/slots'
import type { EditorContext } from '#core/editor/types'

/**
 * Takes the layers out of a container, into its place in the stack, and deletes it. Returns the
 * layers, or null when the container has no parent. The editor's Ungroup and Remove frame and the
 * plugin API's `ungroup` share it.
 */
export function ungroupNode(graph: SceneGraph, containerId: string): string[] | null {
  const container = graph.getNode(containerId)
  const parent = container?.parentId ? graph.getNode(container.parentId) : undefined
  if (!container || !parent) return null
  const released = Array.from(container.childIds)
  let place = parent.childIds.indexOf(containerId)
  for (const id of released) {
    graph.reparentNode(id, parent.id)
    graph.insertChildAt(id, parent.id, place++)
  }
  graph.deleteNode(containerId)
  return released
}

/**
 * Ungroups a group and selects its layers, as one undo step. A group that comes from the
 * component of an instance stays.
 */
export function ungroupSelected(ctx: EditorContext, group: SceneNode | undefined) {
  const { parentId } = group ?? {}
  if (group?.type !== 'GROUP' || !parentId) return
  ctx.undo.runBatch('Ungroup', () => {
    if (prepareSlotEdits(ctx, [parentId])) ungroup(ctx, group, parentId)
  })
}

function ungroup(ctx: EditorContext, group: SceneNode, parentId: string) {
  const parent = ctx.graph.getNode(parentId)
  if (!parent) return
  const before = new Set(ctx.state.selectedIds)
  const place = parent.childIds.indexOf(group.id)
  const removed = { ...group, childIds: [] }
  const layers = ctx.graph.getChildren(group.id).map(({ id, x, y }) => ({ id, at: { x, y } }))

  const release = () => {
    const released = ungroupNode(ctx.graph, removed.id)
    if (released) ctx.setSelectedIds(new Set(released))
  }
  release()
  ctx.undo.push({
    label: 'Ungroup',
    forward: release,
    inverse: () => {
      ctx.graph.createNode('GROUP', parent.id, removed)
      ctx.graph.insertChildAt(removed.id, parent.id, place)
      for (const { id, at } of layers) {
        ctx.graph.reparentNode(id, removed.id)
        ctx.graph.updateNode(id, at)
      }
      ctx.setSelectedIds(new Set(before))
    }
  })
}

import { responsiveCounterparts, type SceneGraph } from '@kalka/scene-graph'

import { isLockedByInstance, prepareSlotEdits } from '#core/editor/components/slots'
import { snapshotSubtree } from '#core/editor/history/subtree'
import { drawnByUse } from '#core/editor/page-elements/containers'
import type { EditorContext } from '#core/editor/types'

import { bringBack, removeLayers } from './history'

function isInside(graph: SceneGraph, id: string, holders: ReadonlySet<string>): boolean {
  let parentId = graph.getNode(id)?.parentId
  while (parentId && !holders.has(parentId)) parentId = graph.getNode(parentId)?.parentId
  return Boolean(parentId)
}

export function createDeleteActions(ctx: EditorContext) {
  /** Where the layers that can go are. Pages are not layers: `deletePage` has its own step. */
  function deletable(ids: Iterable<string>) {
    const { graph } = ctx
    // Breakpoints share their structure: a layer goes from every artboard of its group at once,
    // so undo brings each copy back as it was.
    const wanted = Array.from(ids).flatMap((id) => {
      const layer = graph.getNode(drawnByUse(graph, id))
      return layer ? responsiveCounterparts(graph, layer) : []
    })
    const places = new Map<string, { id: string; parentId: string; index: number }>()
    for (const { id, type, locked, parentId } of wanted) {
      if (locked || type === 'CANVAS' || !parentId || isLockedByInstance(ctx, parentId)) continue
      const index = graph.getNode(parentId)?.childIds.indexOf(id) ?? 0
      places.set(id, { id, parentId, index })
    }
    // What is inside another of them goes and comes back with it.
    const going = new Set(places.keys())
    return Array.from(places.values()).filter(({ id }) => !isInside(graph, id, going))
  }

  function deleteLayers(ids: Iterable<string>, selectedAfter?: ReadonlySet<string>) {
    const places = deletable(ids)
    if (places.length === 0) return
    const parents = new Set(places.map(({ parentId }) => parentId))
    prepareSlotEdits(ctx, parents)
    const removed = places.map((place) => ({
      ...place,
      copies: snapshotSubtree(ctx.graph, place.id)
    }))

    const selectedBefore = new Set(ctx.state.selectedIds)
    const layOutParents = () => {
      for (const parentId of parents) ctx.runLayoutForNode(parentId)
    }
    const remove = () => {
      removeLayers(ctx.graph, removed)
      layOutParents()
    }
    remove()
    const left =
      selectedAfter ??
      Array.from(selectedBefore).filter((id) => ctx.graph.getNode(id) !== undefined)
    ctx.undo.push({
      label: 'Delete',
      forward: () => {
        remove()
        ctx.setSelectedIds(new Set(left))
      },
      inverse: () => {
        bringBack(ctx.graph, removed)
        layOutParents()
        ctx.setSelectedIds(new Set(selectedBefore))
      }
    })
    ctx.setSelectedIds(new Set(left))
  }

  /**
   * Deletes layers with all they hold as one undo step, with any slot it claims. Locked layers
   * stay and, as in Figma, so do those of an instance outside its slots. Deleted layers leave the
   * selection, unless `selectedAfter` says what is selected next.
   */
  const deleteNodes = (ids: Iterable<string>, selectedAfter?: ReadonlySet<string>) =>
    ctx.undo.runBatch('Delete', () => deleteLayers(ids, selectedAfter))

  return { deleteNodes, deleteSelected: () => deleteNodes(ctx.state.selectedIds, new Set()) }
}

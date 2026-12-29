import { isEqual, pick } from 'es-toolkit'

import { TRANSFORM_FIELDS, type SceneNode } from '@kalka/scene-graph'

import { assertNodeEditable } from '#core/editor/capabilities'
import { acceptingParent, acceptsChildren, prepareSlotEdits } from '#core/editor/components/slots'
import type { EditorContext } from '#core/editor/types'
import { computeLayout } from '#core/layout'

import { canMoveInto } from './moves'
import { placesOf, returnToPlaces } from './places'
import { outermostInTree, selectedLayers } from './selection'

/** Moving layers between parents and to a place among a parent's children. */
export function createMoveActions(ctx: EditorContext) {
  /**
   * Runs `move`, which takes a layer to `parentId`, as an undo step that brings it back,
   * with the `fields` it changes. Nothing moves when the layer does not fit in that parent, or an
   * instance keeps one of the two parents from changing. `layout` lays a parent out.
   */
  function recordMove(
    layer: SceneNode,
    parentId: string,
    fields: readonly (typeof TRANSFORM_FIELDS)[number][],
    move: () => void,
    layout: (id: string) => void
  ) {
    const { id } = layer
    const from = layer.parentId ?? ctx.state.currentPageId
    if (!canMoveInto(ctx.graph, id, parentId)) return
    if (!prepareSlotEdits(ctx, [from, parentId])) return
    const index = Math.max(0, ctx.graph.getNode(from)?.childIds.indexOf(id) ?? 0)
    const before = pick(layer, fields)
    move()
    ctx.undo.push({
      label: 'Reorder',
      forward: move,
      inverse: () => {
        ctx.graph.reorderChild(id, from, index)
        ctx.graph.updateNode(id, before)
        for (const parent of new Set([from, parentId])) layout(parent)
      }
    })
  }

  /** Drops a layer at `index` in the flow of an auto layout parent. */
  function reorderInAutoLayout(id: string, parentId: string, index: number) {
    const layer = ctx.graph.getNode(id)
    const parent = ctx.graph.getNode(parentId)
    if (!layer || !parent || parent.layoutMode === 'NONE') return
    const layout = (target: string) => {
      computeLayout(ctx.graph, target)
      ctx.runLayoutForNode(target)
    }
    const move = () => {
      for (const target of [id, parentId]) assertNodeEditable(ctx.graph, target)
      if (ctx.graph.getNode(id)?.parentId !== parentId) {
        // Drawn from where it was dropped, until the layout places it.
        const at = ctx.graph.getAbsolutePosition(id)
        const origin = ctx.graph.getAbsolutePosition(parentId)
        ctx.graph.updateNode(id, { x: at.x - origin.x, y: at.y - origin.y })
      }
      ctx.graph.reorderChild(id, parentId, index)
      layout(parentId)
    }
    recordMove(layer, parentId, ['x', 'y'], move, layout)
  }

  /**
   * Moves a layer to `index` among a parent's children. Into another parent it keeps its place on
   * the canvas, as in Figma, whose layers panel moves a layer out of a frame where it is.
   */
  function reorderChildWithUndo(id: string, parentId: string, index: number) {
    for (const target of [id, parentId]) assertNodeEditable(ctx.graph, target)
    const layer = ctx.graph.getNode(id)
    if (!layer) return
    const parents = new Set([parentId, layer.parentId ?? ctx.state.currentPageId])
    const move = () => {
      ctx.graph.reparentNode(id, parentId)
      ctx.graph.reorderChild(id, parentId, index)
      for (const parent of parents) ctx.runLayoutForNode(parent)
    }
    recordMove(layer, parentId, TRANSFORM_FIELDS, move, ctx.runLayoutForNode)
  }

  /** Whether a layer can go into a parent, or come out of the one it is in. */
  const letsMove = (parentId: string, id: string) =>
    acceptsChildren(ctx, parentId, [id]) && acceptingParent(ctx, parentId, [id]) === parentId

  /** The layers that move when these do: in tree order, without those inside another of them. */
  const layersToMove = (ids: Iterable<string>) =>
    outermostInTree(ctx.graph, ids).map(({ id }) => id)

  /**
   * Moves layers together, in tree order, to a gap between a parent's children as they are now:
   * 0 is before the first, `childIds.length` after the last. Into another parent they keep their
   * place on the canvas. When one of them may not go there, none does.
   */
  function reorderChildrenWithUndo(ids: readonly string[], parentId: string, gap: number) {
    const { graph } = ctx
    const moved = layersToMove(ids)
    const moving = new Set(moved)
    const stack = graph.getNode(parentId)?.childIds
    if (moved.length === 0 || !stack) return
    for (const id of [parentId, ...moved]) assertNodeEditable(graph, id)
    if (graph.closest(parentId, ({ id }) => moving.has(id))) return
    const sources = moved.map((id) => graph.getNode(id)?.parentId ?? ctx.state.currentPageId)
    const fits = moved.every(
      (id, at) =>
        letsMove(sources[at], id) && letsMove(parentId, id) && canMoveInto(graph, id, parentId)
    )
    if (!fits) return

    const rest = stack.filter((id) => !moving.has(id))
    const start = stack.slice(0, gap).filter((id) => !moving.has(id)).length
    const next = rest.at(start)
    if (isEqual(rest.toSpliced(start, 0, ...moved), Array.from(stack))) return

    const parents = new Set([parentId, ...sources])
    // Once all have moved: a layout in between would shift those still waiting in their parent.
    const layOut = () => {
      for (const parent of parents) ctx.runLayoutForNode(parent)
    }
    const move = () => {
      for (const id of moved) {
        ctx.graph.reparentNode(id, parentId)
        const siblings = ctx.graph.getNode(parentId)?.childIds ?? []
        const at = next === undefined ? -1 : siblings.indexOf(next)
        // Counted without the layer itself; past the end is last.
        const index = at === -1 ? Infinity : at - (siblings.indexOf(id) < at ? 1 : 0)
        ctx.graph.reorderChild(id, parentId, index)
      }
      layOut()
    }
    ctx.undo.runBatch('Reorder', () => {
      if (!prepareSlotEdits(ctx, parents)) return
      const places = placesOf(
        graph,
        moved.flatMap((id) => graph.getNode(id) ?? [])
      )
      move()
      ctx.undo.push({
        label: 'Reorder',
        forward: move,
        inverse: () => {
          returnToPlaces(ctx.graph, places)
          layOut()
        }
      })
    })
  }

  /**
   * Moves layers under a new parent, for the caller to record; those that do not fit there stay.
   * False when a parent is the locked part of an instance.
   */
  function reparentNodes(ids: string[], parentId: string): boolean {
    const moved = ids.filter((id) => canMoveInto(ctx.graph, id, parentId))
    if (moved.length === 0) return true
    const left = moved.flatMap((id) => ctx.graph.getNode(id)?.parentId ?? [])
    if (!prepareSlotEdits(ctx, new Set([parentId, ...left]))) return false
    for (const id of moved) ctx.graph.reparentNode(id, parentId)
    return true
  }

  /**
   * Moves the selection to another page, where it is no longer selected. Layers in the locked part
   * of an instance stay where they are.
   */
  function moveToPage(pageId: string) {
    if (ctx.graph.getNode(pageId)?.type !== 'CANVAS') return
    const leaving = selectedLayers(ctx).filter(
      ({ parentId }) => parentId && parentId !== pageId && prepareSlotEdits(ctx, [parentId])
    )
    const places = placesOf(ctx.graph, leaving)
    if (places.length === 0) return
    const selection = new Set(ctx.state.selectedIds)
    const move = () => {
      for (const { id } of places) ctx.graph.reparentNode(id, pageId)
      ctx.setSelectedIds(new Set())
    }
    move()
    ctx.undo.push({
      label: 'Move to page',
      forward: move,
      inverse: () => {
        returnToPlaces(ctx.graph, places)
        ctx.setSelectedIds(new Set(selection))
      }
    })
  }

  return {
    reorderInAutoLayout,
    reorderChildWithUndo,
    reorderChildrenWithUndo,
    layersToMove,
    letsMove,
    reparentNodes,
    moveToPage: (pageId: string) => ctx.undo.runBatch('Move to page', () => moveToPage(pageId))
  }
}

import { pick } from 'es-toolkit'

import { createsComponentCycle, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { assertNodeEditable } from '#core/editor/capabilities'
import { prepareSlotEdits } from '#core/editor/components/slots'
import type { EditorContext } from '#core/editor/types'
import { computeLayout } from '#core/layout'

import { placesOf, returnToPlaces } from './places'
import { selectedLayers } from './selection'

/** What a change of parent sets on a layer that keeps its place on the canvas. */
const TRANSFORM = ['x', 'y', 'rotation', 'flipX', 'flipY'] as const

/**
 * Whether Figma lets a layer go in this parent: a section goes only on a page or in a section, and
 * a component never holds itself, not even through an instance.
 */
function fitsIn(graph: SceneGraph, id: string, parentId: string): boolean {
  const parent = graph.getNode(parentId)?.type
  const holdsSections = parent === undefined || parent === 'CANVAS' || parent === 'SECTION'
  if (!holdsSections && graph.getNode(id)?.type === 'SECTION') return false
  return !createsComponentCycle(graph, id, parentId)
}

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
    fields: readonly (typeof TRANSFORM)[number][],
    move: () => void,
    layout: (id: string) => void
  ) {
    const { id } = layer
    const from = layer.parentId ?? ctx.state.currentPageId
    if (from !== parentId && !fitsIn(ctx.graph, id, parentId)) return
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
    recordMove(layer, parentId, TRANSFORM, move, ctx.runLayoutForNode)
  }

  /**
   * Moves layers under a new parent, for the caller to record; those that do not fit there stay.
   * False when a parent is the locked part of an instance.
   */
  function reparentNodes(ids: string[], parentId: string): boolean {
    const moved = ids.filter((id) => fitsIn(ctx.graph, id, parentId))
    if (moved.length === 0) return true
    const left = moved.flatMap((id) => ctx.graph.getNode(id)?.parentId ?? [])
    if (!prepareSlotEdits(ctx, new Set([parentId, ...left]))) return false
    for (const id of moved) ctx.graph.reparentNode(id, parentId)
    return true
  }

  /** Moves the selection to another page, where it is no longer selected. */
  function moveToPage(pageId: string) {
    if (ctx.graph.getNode(pageId)?.type !== 'CANVAS') return
    const elsewhere = selectedLayers(ctx).filter((layer) => layer.parentId !== pageId)
    const places = placesOf(ctx.graph, elsewhere)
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

  return { reorderInAutoLayout, reorderChildWithUndo, reparentNodes, moveToPage }
}

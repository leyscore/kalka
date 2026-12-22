import { isNotNil } from 'es-toolkit/predicate'

import type { SceneNode } from '@kalka/scene-graph'
import {
  getAxisAlignedBoundsInParent,
  getParentWorldMatrix,
  getWorldMatrix,
  localTransformFromWorld
} from '@kalka/scene-graph/coordinate'
import { computeBounds } from '@kalka/scene-graph/geometry'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import type { EditorContext } from '#core/editor/types'

/** Space Figma leaves between a duplicated top-level frame and the layers to its left. */
const DUPLICATE_FRAME_GAP = 40

function overlaps(a: Rect, b: Rect) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

export function createClipboardPlacementActions(ctx: EditorContext) {
  function centerNodesAt(nodeIds: string[], cx: number, cy: number) {
    const items = nodeIds.map((id) => ctx.graph.getNode(id)).filter(isNotNil)
    const bounds = computeBounds(items)
    if (bounds.width === 0 && bounds.height === 0 && items.length === 0) return
    translate(nodeIds, cx - (bounds.x + bounds.width / 2), cy - (bounds.y + bounds.height / 2))
  }

  /**
   * Where Figma puts a lone duplicate: on top of the original, except that a top-level frame, on
   * the page or in a section, goes to the first free place on its right.
   */
  function duplicatePosition(node: SceneNode, placed: readonly Rect[]): Vector {
    const parentId = node.parentId ?? ctx.state.currentPageId
    const parent = ctx.graph.getNode(parentId)
    const topLevel = !parent || parent.type === 'CANVAS' || parent.type === 'SECTION'
    if (node.type !== 'FRAME' || !topLevel) return { x: node.x, y: node.y }

    const box = getAxisAlignedBoundsInParent([node], parentId, ctx.graph)
    const others = [
      ...ctx.graph
        .getChildren(parentId)
        .map((sibling) => getAxisAlignedBoundsInParent([sibling], parentId, ctx.graph)),
      ...placed
    ]
    const candidate = { ...box, x: box.x + box.width + DUPLICATE_FRAME_GAP }
    for (;;) {
      const blocker = others.find((other) => overlaps(candidate, other))
      if (!blocker) break
      candidate.x = blocker.x + blocker.width + DUPLICATE_FRAME_GAP
    }
    return { x: node.x + candidate.x - box.x, y: node.y }
  }

  /**
   * How far right several top-level frames' copies go: past the whole selection, then past any
   * layer in the way, so each copy keeps its place among the others. Null when the selection is
   * not frames side by side on one page or section, whose copies land on the originals.
   */
  function duplicateGroupOffset(nodes: readonly SceneNode[]): number | null {
    const parentId = nodes[0]?.parentId ?? ctx.state.currentPageId
    const parent = ctx.graph.getNode(parentId)
    const topLevel = !parent || parent.type === 'CANVAS' || parent.type === 'SECTION'
    if (
      !topLevel ||
      nodes.length < 2 ||
      nodes.some((node) => node.type !== 'FRAME' || (node.parentId ?? parentId) !== parentId)
    )
      return null
    const boxes = nodes.map((node) => getAxisAlignedBoundsInParent([node], parentId, ctx.graph))
    const union = getAxisAlignedBoundsInParent([...nodes], parentId, ctx.graph)
    const selected = new Set(nodes.map((node) => node.id))
    const others = ctx.graph
      .getChildren(parentId)
      .filter((sibling) => !selected.has(sibling.id))
      .map((sibling) => getAxisAlignedBoundsInParent([sibling], parentId, ctx.graph))
    const blockerAt = (offset: number) => {
      const shifted = boxes.map((box) => ({ ...box, x: box.x + offset }))
      return others.find((other) => shifted.some((box) => overlaps(box, other)))
    }
    let offset = union.width + DUPLICATE_FRAME_GAP
    for (let blocker = blockerAt(offset); blocker; blocker = blockerAt(offset))
      offset = blocker.x + blocker.width + DUPLICATE_FRAME_GAP - union.x
    return offset
  }

  function translate(nodeIds: string[], dx: number, dy: number) {
    for (const id of nodeIds) {
      const node = ctx.graph.getNode(id)
      if (node) ctx.graph.updateNode(id, { x: node.x + dx, y: node.y + dy })
    }
  }

  /** The visible part of the canvas, or null when the editor has no viewport. */
  function viewportRect(): Rect | null {
    const { width, height } = ctx.getViewportSize()
    if (width <= 0 || height <= 0) return null
    const { panX, panY, zoom } = ctx.state
    return { x: -panX / zoom, y: -panY / zoom, width: width / zoom, height: height / zoom }
  }

  /** Centers each axis of the layers that does not fit inside their frame. */
  function fitInside(nodeIds: string[], parentId: string) {
    const parent = ctx.graph.getNode(parentId)
    const items = nodeIds.map((id) => ctx.graph.getNode(id)).filter(isNotNil)
    if (!parent || parent.type === 'CANVAS' || items.length === 0) return
    const box = computeBounds(items)
    const fitsX = box.x >= 0 && box.x + box.width <= parent.width
    const fitsY = box.y >= 0 && box.y + box.height <= parent.height
    translate(
      nodeIds,
      fitsX ? 0 : (parent.width - box.width) / 2 - box.x,
      fitsY ? 0 : (parent.height - box.height) / 2 - box.y
    )
  }

  /** Turns and flips pasted layers back to how they were drawn when copied, as Figma keeps them. */
  function keepCanvasTransforms(nodeIds: readonly string[], transforms: readonly Mat3[]) {
    for (const [index, world] of transforms.entries()) {
      const id = nodeIds.at(index)
      const node = id ? ctx.graph.getNode(id) : undefined
      if (!id || !node) continue
      const parent = node.parentId ? ctx.graph.getNode(node.parentId) : undefined
      const local = localTransformFromWorld(node, world, getParentWorldMatrix(parent, ctx.graph))
      if (local) ctx.graph.updateNode(id, local)
    }
  }

  /**
   * Places layers pasted from another app, whose copied position means nothing here: at the
   * cursor for Paste here, otherwise in the middle of the view and inside the frame they go into.
   */
  function placeForeignPaste(nodeIds: string[], parentId: string, cursor?: Vector) {
    if (cursor) {
      centerNodesAtCanvasPoint(nodeIds, parentId, cursor)
      return
    }
    const view = viewportRect()
    if (view)
      centerNodesAtCanvasPoint(nodeIds, parentId, {
        x: view.x + view.width / 2,
        y: view.y + view.height / 2
      })
    fitInside(nodeIds, parentId)
  }

  /** Centers layers of `parentId` over another layer, wherever that layer sits. */
  function centerOver(nodeIds: string[], parentId: string, overId: string) {
    const over = ctx.graph.getNode(overId)
    if (!over) return
    centerNodesAtCanvasPoint(
      nodeIds,
      parentId,
      Matrix.mapPoint(getWorldMatrix(over, ctx.graph), { x: over.width / 2, y: over.height / 2 })
    )
  }

  /**
   * Places pasted layers as Figma does. Layers copied out of a frame keep their offset inside the
   * frame they are pasted into; top-level layers keep their place on the canvas. An axis that
   * does not fit inside the destination frame is centered in it, and layers that would land out
   * of view are centered in the view. A paste that could not go into the selected layer
   * (`requestedId`), such as an instance into its own main component, lands over that layer.
   */
  function placePasted(
    nodeIds: string[],
    sourceParentId: string | undefined,
    targetId: string,
    requestedId = targetId
  ) {
    if (requestedId !== targetId) {
      centerOver(nodeIds, targetId, requestedId)
      return
    }
    const items = nodeIds.map((id) => ctx.graph.getNode(id)).filter(isNotNil)
    if (items.length === 0) return
    const target = ctx.graph.getNode(targetId)
    const source = sourceParentId ? ctx.graph.getNode(sourceParentId) : undefined
    const toCanvas = (node: SceneNode | undefined) =>
      node && node.type !== 'CANVAS' ? ctx.graph.getAbsolutePosition(node.id) : { x: 0, y: 0 }

    // Copied coordinates are relative to the source frame, or absolute for top-level layers.
    const relative = source !== undefined && source.type !== 'CANVAS'
    if (!relative || target?.type === 'CANVAS') {
      const from = relative ? toCanvas(source) : { x: 0, y: 0 }
      const to = toCanvas(target)
      translate(nodeIds, from.x - to.x, from.y - to.y)
    }

    fitInside(nodeIds, targetId)

    const view = viewportRect()
    if (!view) return
    const origin = toCanvas(target)
    const box = computeBounds(items)
    if (!overlaps({ ...box, x: box.x + origin.x, y: box.y + origin.y }, view)) {
      centerNodesAt(
        nodeIds,
        view.x + view.width / 2 - origin.x,
        view.y + view.height / 2 - origin.y
      )
    }
  }

  /**
   * Places layers pasted back into the frame they were copied out of, where they were in it, as
   * Figma does. Out of view, they go onto the page in the middle of the view instead.
   */
  function placeReturned(nodeIds: string[], parentId: string) {
    const view = viewportRect()
    const items = nodeIds.map((id) => ctx.graph.getNode(id)).filter(isNotNil)
    if (!view || items.length === 0) return
    const origin = ctx.graph.getAbsolutePosition(parentId)
    const box = computeBounds(items)
    if (overlaps({ ...box, x: box.x + origin.x, y: box.y + origin.y }, view)) return
    const pageId = ctx.state.currentPageId
    for (const id of nodeIds) ctx.graph.reparentNode(id, pageId)
    centerNodesAtCanvasPoint(nodeIds, pageId, {
      x: view.x + view.width / 2,
      y: view.y + view.height / 2
    })
  }

  /** Centers layers of `parentId` on a canvas point, through the parent's rotation and flips. */
  function centerNodesAtCanvasPoint(nodeIds: string[], parentId: string, point: Vector) {
    const toParent = Matrix.invert(getParentWorldMatrix(ctx.graph.getNode(parentId), ctx.graph))
    const local = toParent ? Matrix.mapPoint(toParent, point) : point
    centerNodesAt(nodeIds, local.x, local.y)
  }

  return {
    centerNodesAt,
    centerNodesAtCanvasPoint,
    duplicatePosition,
    duplicateGroupOffset,
    keepCanvasTransforms,
    placeForeignPaste,
    placePasted,
    placeReturned
  }
}

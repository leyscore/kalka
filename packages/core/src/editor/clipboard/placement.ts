import { compact } from 'es-toolkit/array'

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

const rightOf = ({ x, width }: Rect) => x + width
const bottomOf = ({ y, height }: Rect) => y + height
const centerOf = ({ x, y, width, height }: Rect): Vector => ({
  x: x + width / 2,
  y: y + height / 2
})
const movedBy = (box: Rect, by: Vector): Rect => ({ ...box, x: box.x + by.x, y: box.y + by.y })

const overlap = (one: Rect, other: Rect): boolean =>
  one.x < rightOf(other) &&
  other.x < rightOf(one) &&
  one.y < bottomOf(other) &&
  other.y < bottomOf(one)

/** How far to move a span so that it is centered in `room`, or nothing when it fits there. */
const shiftToFit = (start: number, size: number, room: number): number =>
  start >= 0 && start + size <= room ? 0 : (room - size) / 2 - start

/** Where pasted, dropped and duplicated layers go. Layers placed together keep their spacing. */
export function createClipboardPlacementActions(ctx: EditorContext) {
  const layersOf = (ids: readonly string[]) => compact(ids.map((id) => ctx.graph.getNode(id)))

  const boxOf = (ids: readonly string[]) => computeBounds(layersOf(ids))

  function moveBy(ids: readonly string[], by: Vector) {
    for (const { id, x, y } of layersOf(ids)) ctx.graph.updateNode(id, { x: x + by.x, y: y + by.y })
  }

  /** Centers layers on a point of the layer they are in. */
  function centerOn(ids: readonly string[], point: Vector) {
    const center = centerOf(boxOf(ids))
    moveBy(ids, { x: point.x - center.x, y: point.y - center.y })
  }

  /** A canvas point as a layer's children see it, through that layer's rotation and flips. */
  function toChildrenOf(parentId: string, point: Vector): Vector {
    const toCanvas = getParentWorldMatrix(ctx.graph.getNode(parentId), ctx.graph)
    const toChildren = Matrix.invert(toCanvas)
    return toChildren ? Matrix.mapPoint(toChildren, point) : point
  }

  function centerNodesAtCanvasPoint(ids: readonly string[], parentId: string, point: Vector) {
    centerOn(ids, toChildrenOf(parentId, point))
  }

  /** The part of the canvas on screen, or null when the editor has no viewport. */
  function visibleArea(): Rect | null {
    const { width, height } = ctx.getViewportSize()
    if (width <= 0 || height <= 0) return null
    const { panX, panY, zoom } = ctx.state
    return { x: -panX / zoom, y: -panY / zoom, width: width / zoom, height: height / zoom }
  }

  const isPage = (layer: SceneNode | undefined) => !layer || layer.type === 'CANVAS'

  /** Where the children of a layer count from, on the canvas. */
  const originOf = (id: string | undefined): Vector =>
    !id || isPage(ctx.graph.getNode(id)) ? { x: 0, y: 0 } : ctx.graph.getAbsolutePosition(id)

  /** Centers layers in the frame they are in, along each axis where they do not fit in it. */
  function fitInside(ids: readonly string[], parentId: string) {
    const frame = ctx.graph.getNode(parentId)
    if (!frame || isPage(frame) || layersOf(ids).length === 0) return
    const box = boxOf(ids)
    moveBy(ids, {
      x: shiftToFit(box.x, box.width, frame.width),
      y: shiftToFit(box.y, box.height, frame.height)
    })
  }

  /**
   * How far right of the originals Figma puts their duplicates. Frames on one page or section go
   * past the last of them, then past every layer in the way, keeping their places among
   * themselves; anything else lands on its original.
   */
  function duplicateOffset(originals: readonly SceneNode[]): number {
    const first = originals.at(0)
    const parentId = first?.parentId ?? ctx.state.currentPageId
    const parent = ctx.graph.getNode(parentId)
    const besideEachOther = originals.every(
      (layer) => layer.type === 'FRAME' && (layer.parentId ?? parentId) === parentId
    )
    if (!first || !besideEachOther || !(isPage(parent) || parent?.type === 'SECTION')) return 0

    const box = (...layers: SceneNode[]) =>
      getAxisAlignedBoundsInParent(layers, parentId, ctx.graph)
    const copied = new Set(originals.map(({ id }) => id))
    const obstacles = ctx.graph
      .getChildren(parentId)
      .flatMap((layer) => (copied.has(layer.id) ? [] : box(layer)))
    const copies = originals.map((layer) => box(layer))
    const whole = box(...originals)
    const obstacleAt = (offset: number) => {
      const moved = copies.map((copy) => movedBy(copy, { x: offset, y: 0 }))
      return obstacles.find((obstacle) => moved.some((copy) => overlap(copy, obstacle)))
    }

    let offset = whole.width + DUPLICATE_FRAME_GAP
    let obstacle = obstacleAt(offset)
    while (obstacle) {
      offset = rightOf(obstacle) + DUPLICATE_FRAME_GAP - whole.x
      obstacle = obstacleAt(offset)
    }
    return offset
  }

  /** Turns and flips pasted layers back to how they were drawn when copied, as Figma keeps them. */
  function keepCanvasTransforms(ids: readonly string[], drawn: readonly Mat3[]) {
    ids.forEach((id, index) => {
      const layer = ctx.graph.getNode(id)
      const world = drawn.at(index)
      if (!layer || !world) return
      const parent = layer.parentId ? ctx.graph.getNode(layer.parentId) : undefined
      const local = localTransformFromWorld(layer, world, getParentWorldMatrix(parent, ctx.graph))
      if (local) ctx.graph.updateNode(id, local)
    })
  }

  /**
   * Places layers pasted from another app, whose copied position means nothing here: at the
   * cursor for Paste here, otherwise in the middle of the view and inside the frame they go into.
   */
  function placeForeignPaste(ids: readonly string[], parentId: string, cursor?: Vector) {
    const view = visibleArea()
    const point = cursor ?? (view && centerOf(view))
    if (point) centerNodesAtCanvasPoint(ids, parentId, point)
    if (!cursor) fitInside(ids, parentId)
  }

  /**
   * Places pasted layers as Figma does. Layers copied out of a frame keep their offset inside the
   * frame they are pasted into; top-level layers keep their place on the canvas. An axis that
   * does not fit inside the destination frame is centered in it, and layers that would land out
   * of view are centered in the view. A paste that could not go into the selected layer
   * (`requestedId`), such as an instance into its own main component, lands over that layer.
   */
  function placePasted(
    ids: readonly string[],
    sourceParentId: string | undefined,
    targetId: string,
    requestedId = targetId
  ) {
    if (requestedId !== targetId) {
      const over = ctx.graph.getNode(requestedId)
      if (!over) return
      const middle = { x: over.width / 2, y: over.height / 2 }
      const point = Matrix.mapPoint(getWorldMatrix(over, ctx.graph), middle)
      centerNodesAtCanvasPoint(ids, targetId, point)
      return
    }

    const source = sourceParentId ? ctx.graph.getNode(sourceParentId) : undefined
    const origin = originOf(targetId)
    // Copied positions count from the source frame, or from the canvas for top-level layers.
    if (isPage(source) || ctx.graph.getNode(targetId)?.type === 'CANVAS') {
      const from = originOf(sourceParentId)
      moveBy(ids, { x: from.x - origin.x, y: from.y - origin.y })
    }
    fitInside(ids, targetId)

    const view = visibleArea()
    if (!view || overlap(movedBy(boxOf(ids), origin), view)) return
    const middle = centerOf(view)
    centerOn(ids, { x: middle.x - origin.x, y: middle.y - origin.y })
  }

  /**
   * Places layers pasted back into the frame they were copied out of, where they were in it, as
   * Figma does. Out of view, they go onto the page in the middle of the view instead.
   */
  function placeReturned(ids: readonly string[], parentId: string) {
    const view = visibleArea()
    if (!view || overlap(movedBy(boxOf(ids), originOf(parentId)), view)) return
    const pageId = ctx.state.currentPageId
    for (const id of ids) ctx.graph.reparentNode(id, pageId)
    centerNodesAtCanvasPoint(ids, pageId, centerOf(view))
  }

  return {
    centerNodesAtCanvasPoint,
    duplicateOffset,
    keepCanvasTransforms,
    placeForeignPaste,
    placePasted,
    placeReturned
  }
}

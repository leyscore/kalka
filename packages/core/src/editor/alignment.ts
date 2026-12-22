import type { SceneNode } from '@kalka/scene-graph'
import { getAbsolutePositionFull, getWorldMatrix } from '@kalka/scene-graph/coordinate'
import { computeAbsoluteBounds } from '@kalka/scene-graph/geometry'
import Matrix from '@kalka/scene-graph/matrix'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import { createFlipRotateActions } from './alignment/flip-rotate'
import {
  canPositionNode,
  canTidyUp,
  smartSelectionOf,
  type SmartGrid
} from './alignment/smart-selection'
import { tidyPositions, type TidyItem } from './alignment/tidy'
import { collectNodePositions, pushPositionUndo } from './history/position'
import type { EditorContext } from './types'

type Axis = 'horizontal' | 'vertical'
type Alignment = 'min' | 'center' | 'max'

/** Where a layer of `size` starts for each alignment between `from` and `to`. */
const PLACE: Record<Alignment, (from: number, to: number, size: number) => number> = {
  min: (from) => from,
  center: (from, to, size) => (from + to) / 2 - size / 2,
  max: (_from, to, size) => to - size
}

/** The fields that place and measure a box along each axis. */
const ALONG = {
  horizontal: { start: 'x', size: 'width' },
  vertical: { start: 'y', size: 'height' }
} as const

const ORIGIN: Vector = { x: 0, y: 0 }

export function createAlignmentActions(ctx: EditorContext) {
  function layersOf(ids: Iterable<string>): SceneNode[] {
    return Array.from(ids, (id) => ctx.graph.getNode(id)).filter((node) => node !== undefined)
  }

  /** The layers, when there are `count` or more and each can be placed freely. */
  function placeable(ids: readonly string[], count: number): SceneNode[] | null {
    const nodes = layersOf(ids)
    const free = nodes.every((node) => canPositionNode(ctx.graph, node))
    return free && nodes.length >= count ? nodes : null
  }

  /** Runs `move` on the layers as one undo step, then lays out what it moved. */
  function rearrange(label: string, nodeIds: readonly string[], move: () => void) {
    const before = collectNodePositions(ctx, nodeIds)
    move()
    pushPositionUndo(ctx, label, before, collectNodePositions(ctx, before.keys()))
    for (const id of nodeIds) ctx.runLayoutForNode(id)
    ctx.requestRender()
  }

  /** The layers' boxes on the page, as Tidy up and smart selection see them. */
  function boxesOf(nodes: readonly SceneNode[]): TidyItem[] {
    return nodes.map((node) => {
      const box = getAbsolutePositionFull(node, ctx.graph)
      return { id: node.id, x: box.boundX, y: box.boundY, width: box.width, height: box.height }
    })
  }

  /** A move on the page as the node's parent sees it, turned and flipped with the parent. */
  function moveInParent(node: SceneNode, move: Vector): Vector | null {
    const parent = node.parentId ? ctx.graph.getNode(node.parentId) : undefined
    if (!parent) return move
    const toParent = Matrix.invert(getWorldMatrix(parent, ctx.graph))
    if (!toParent) return null
    const from = Matrix.mapPoint(toParent, ORIGIN)
    const to = Matrix.mapPoint(toParent, move)
    return { x: to.x - from.x, y: to.y - from.y }
  }

  /** Moves each layer so its box's top left corner lands on its target on the page. */
  function moveBoxesTo(targets: ReadonlyMap<string, Vector>) {
    for (const [id, target] of targets) {
      const node = ctx.graph.getNode(id)
      if (!node) continue
      const { boundX, boundY } = getAbsolutePositionFull(node, ctx.graph)
      const move = moveInParent(node, { x: target.x - boundX, y: target.y - boundY })
      if (move) ctx.graph.updateNode(id, { x: node.x + move.x, y: node.y + move.y })
    }
  }

  /** Aligns layers with each other, or a single one with its parent. */
  function alignNodes(nodeIds: string[], axis: Axis, align: Alignment) {
    const nodes = layersOf(nodeIds)
    if (nodes.length === 0) return
    const { start, size } = ALONG[axis]
    const places = new Map(nodes.map(({ id }) => [id, ctx.graph.getAbsolutePosition(id)]))
    const originOf = ({ parentId }: SceneNode) =>
      parentId ? ctx.graph.getAbsolutePosition(parentId) : ORIGIN
    const [only, ...others] = nodes
    const parent = only.parentId ? ctx.graph.getNode(only.parentId) : undefined
    const alone = others.length === 0
    const area: Rect = alone
      ? { ...ORIGIN, width: parent?.width ?? 0, height: parent?.height ?? 0 }
      : computeAbsoluteBounds(nodes, (id) => places.get(id) ?? ORIGIN)
    const from = area[start]
    rearrange('Align', nodeIds, () => {
      for (const node of nodes) {
        const place = PLACE[align](from, from + area[size], node[size])
        const origin = alone ? ORIGIN : originOf(node)
        ctx.graph.updateNode(node.id, { [start]: place - origin[start] })
      }
    })
  }

  const canDistributeNodes = (nodeIds: string[]) => placeable(nodeIds, 3) !== null

  /** Spaces layers evenly between the first and the last along the axis, which stay in place. */
  function distributeNodes(nodeIds: string[], axis: Axis) {
    const nodes = placeable(nodeIds, 3)
    if (!nodes) return
    const { start, size } = ALONG[axis]
    const boxes = boxesOf(nodes).sort((a, b) => a[start] - b[start] || a.id.localeCompare(b.id))
    const [first] = boxes
    const last = boxes[boxes.length - 1]
    const filled = boxes.reduce((total, box) => total + box[size], 0)
    const gap = (last[start] + last[size] - first[start] - filled) / (boxes.length - 1)
    let next = first[start]
    const targets = new Map<string, Vector>()
    for (const box of boxes) {
      targets.set(box.id, { x: box.x, y: box.y, [start]: next })
      next += box[size] + gap
    }
    rearrange('Distribute', nodeIds, () => moveBoxesTo(targets))
  }

  const canTidyNodes = (nodeIds: string[]) => placeable(nodeIds, 2) !== null

  /** Figma's Tidy up: the layers in an evenly spaced grid of the rows and columns they form. */
  function tidyNodes(nodeIds: string[]) {
    const nodes = placeable(nodeIds, 2)
    if (nodes) rearrange('Tidy up', nodeIds, () => moveBoxesTo(tidyPositions(boxesOf(nodes))))
  }

  /**
   * The selection as Figma's smart selection, three or more layers evenly spaced in a row, a
   * column or a grid, whose gaps and order the canvas handles change; null otherwise.
   */
  function smartSelection(nodeIds: Iterable<string>): SmartGrid | null {
    return smartSelectionOf(ctx.graph, nodeIds)
  }

  /** Whether Tidy up would rearrange the layers: they can move and are not evenly placed yet. */
  function canTidyUpSelection(nodeIds: Iterable<string>): boolean {
    return canTidyUp(ctx.graph, nodeIds)
  }

  /**
   * Moves layers so their boxes' top left corners land on the given points on the page, as a
   * smart selection handle previews; `commitArrangement` records it.
   */
  function arrangeNodes(targets: ReadonlyMap<string, Vector>) {
    moveBoxesTo(targets)
    for (const id of targets.keys()) ctx.runLayoutForNode(id)
    ctx.requestRender()
  }

  /** Records the layers' moves since `originals`, their positions in their parents, as one step. */
  function commitArrangement(originals: ReadonlyMap<string, Vector>, label: string) {
    const before = new Map(originals)
    const after = collectNodePositions(ctx, before.keys())
    const moved = [...after].some(([id, { x, y }]) => {
      const from = before.get(id)
      return from?.x !== x || from.y !== y
    })
    if (moved) pushPositionUndo(ctx, label, before, after)
  }

  return {
    alignNodes,
    arrangeNodes,
    canDistributeNodes,
    canTidyNodes,
    canTidyUpSelection,
    commitArrangement,
    distributeNodes,
    ...createFlipRotateActions(ctx),
    smartSelection,
    tidyNodes
  }
}

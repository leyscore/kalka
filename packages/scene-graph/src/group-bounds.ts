import { getAxisAlignedBoundsInParent, getNodeLocalMatrix } from './coordinate'
import type { SceneGraph } from './index'
import Matrix from './matrix'
import { FITTED_CONTAINER_TYPES } from './node-defaults'
import type { Rect, Vector } from './primitives'
import { slantAround } from './slant'
import type { SceneNode } from './types'

type Placement = Rect & Pick<SceneNode, 'slant'>
type Placements = Map<string, Placement>

/** What `fitEnclosingGroups` changed, enough to undo it and do it again. */
export interface GroupFit {
  before: Placements
  after: Placements
  /** The groups left empty, inner ones first, and where each was among its parent's layers. */
  removed: Array<{ node: SceneNode; index: number }>
}

export interface GroupFitOptions {
  /**
   * The box of what a boolean operation draws, in its parent's axes, which is the size Figma gives
   * it. Only a renderer can combine paths, so it measures this; null falls back on the operands.
   */
  booleanBounds?: (node: SceneNode) => Rect | null
}

/** The groups and booleans around these parents, themselves included, inner ones first. */
function enclosingGroups(graph: SceneGraph, parentIds: Iterable<string>): SceneNode[] {
  const byDepth: Array<Map<string, SceneNode>> = []
  for (const parentId of parentIds) {
    const inwards: SceneNode[] = []
    let group = graph.getNode(parentId)
    while (group && FITTED_CONTAINER_TYPES.has(group.type)) {
      inwards.unshift(group)
      group = group.parentId ? graph.getNode(group.parentId) : undefined
    }
    for (const [depth, node] of inwards.entries()) {
      byDepth[depth] ??= new Map()
      byDepth[depth].set(node.id, node)
    }
  }
  return byDepth.toReversed().flatMap((groups) => [...groups.values()])
}

/** Layers above a mask show through it alone, so only it and other masks count, as in Figma. */
function layersThatCount(children: SceneNode[]): SceneNode[] {
  const firstMask = children.findIndex(({ isMask }) => isMask)
  return firstMask === -1
    ? children
    : children.filter(({ isMask }, index) => isMask || index < firstMask)
}

function placementOf({ x, y, width, height, slant }: SceneNode): Placement {
  return { x, y, width, height, slant }
}

const pickSize = ({ width, height }: Rect) => ({ width, height })

/** Where a turned group goes to fill `inner`, a box in its own axes: layers turn about their middle. */
function turnedBox(group: SceneNode, { x, y, width, height }: Rect): Rect {
  const middle = Matrix.mapPoint(getNodeLocalMatrix(group), { x: x + width / 2, y: y + height / 2 })
  return { x: middle.x - width / 2, y: middle.y - height / 2, width, height }
}

/** The box of a group around the layers in it, and how far that moves its own coordinates. */
function boxAround(
  graph: SceneGraph,
  group: SceneNode,
  parentId: string,
  layers: SceneNode[],
  { booleanBounds }: GroupFitOptions
): { box: Rect; shift: Vector } {
  if (group.rotation !== 0) {
    const { x, y, ...size } = getAxisAlignedBoundsInParent(layers, group.id, graph)
    return { box: turnedBox(group, { x, y, ...size }), shift: { x, y } }
  }
  const drawn = group.type === 'BOOLEAN_OPERATION' ? booleanBounds?.(group) : null
  const box = drawn ?? getAxisAlignedBoundsInParent(layers, parentId, graph)
  return { box, shift: { x: box.x - group.x, y: box.y - group.y } }
}

/** Puts a group around its layers, and moves them the other way so that they stay in place. */
function fitGroup(
  graph: SceneGraph,
  group: SceneNode,
  children: SceneNode[],
  fit: GroupFit,
  options: GroupFitOptions
): void {
  if (!group.parentId || group.flipX || group.flipY) return
  // The group of an SVG in a page is what its element holds, turned or not.
  if (group.rotation !== 0 && group.writtenElement === null) return
  const counted = layersThatCount(children)
  const { box, shift } = boxAround(graph, group, group.parentId, counted, options)
  const keepsSize = box.width === group.width && box.height === group.height
  if (shift.x === 0 && shift.y === 0 && keepsSize) return

  const nodes = [group, ...children]
  for (const node of nodes) {
    if (!fit.before.has(node.id)) fit.before.set(node.id, placementOf(node))
  }
  const slant = group.slant && slantAround(group, counted, { ...shift, ...pickSize(box) })
  graph.updateNode(group.id, { ...box, slant })
  for (const { id, x, y } of children) graph.updateNode(id, { x: x - shift.x, y: y - shift.y })
  for (const { id } of nodes) {
    const moved = graph.getNode(id)
    if (moved) fit.after.set(id, placementOf(moved))
  }
}

/** Takes away a group without layers. An empty boolean stays, as in Figma. */
function removeEmptyGroup(graph: SceneGraph, group: SceneNode, fit: GroupFit): void {
  if (group.type !== 'GROUP' || !group.parentId) return
  const siblings = graph.getNode(group.parentId)?.childIds ?? []
  fit.removed.push({ node: structuredClone(group), index: siblings.indexOf(group.id) })
  graph.deleteNode(group.id)
}

/**
 * Fits the groups and booleans around these parents to their layers again, once one was moved,
 * resized or taken out, and removes the groups left empty. Every layer stays where it is on the
 * canvas. As in Figma, a turned or mirrored group keeps its box, unless it is a turned one of an SVG
 * in a page. Null when nothing changed.
 */
export function fitEnclosingGroups(
  graph: SceneGraph,
  parentIds: Iterable<string>,
  options: GroupFitOptions = {}
): GroupFit | null {
  const fit: GroupFit = { before: new Map(), after: new Map(), removed: [] }
  for (const group of enclosingGroups(graph, parentIds)) {
    const children = graph.getChildren(group.id)
    if (children.length > 0) fitGroup(graph, group, children, fit, options)
    else removeEmptyGroup(graph, group, fit)
  }
  return fit.before.size > 0 || fit.removed.length > 0 ? fit : null
}

/** Does a fit again after `undoGroupFit`. */
export function redoGroupFit(graph: SceneGraph, { after, removed }: GroupFit): void {
  for (const [id, placement] of after) graph.updateNode(id, placement)
  for (const { node } of removed) graph.deleteNode(node.id)
}

/** Gives back the groups that a fit removed and the boxes that it changed. */
export function undoGroupFit(graph: SceneGraph, { before, removed }: GroupFit): void {
  // An outer group goes back first, so that the inner one has a parent again.
  for (const { node, index } of removed.toReversed()) {
    const parentId = node.parentId ?? graph.rootId
    graph.createNode(node.type, parentId, { ...structuredClone(node), childIds: [] })
    if (index >= 0) graph.insertChildAt(node.id, parentId, index)
  }
  for (const [id, placement] of before) graph.updateNode(id, placement)
}

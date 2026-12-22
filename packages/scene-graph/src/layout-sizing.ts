import type { SceneGraph } from './index'
import type { LayoutSizing, SceneNode, TextAutoResize } from './types'

/**
 * Fixed, hug or fill, for one side of a layer. No field holds that answer: Figma spreads it over
 * the layer and its parent. A layer fills with its `layoutGrow` along the parent's direction and
 * with its `layoutAlignSelf` across it. A frame hugs through `primaryAxisSizing` and
 * `counterAxisSizing`, a text through `textAutoResize`.
 */
export type LayoutSizingAxis = 'HORIZONTAL' | 'VERTICAL'

const HUG_FIELDS = { along: 'primaryAxisSizing', across: 'counterAxisSizing' } as const

/** How an axis runs relative to a frame's direction; null for a frame without auto layout. */
function runs(axis: LayoutSizingAxis, { layoutMode }: SceneNode): keyof typeof HUG_FIELDS | null {
  if (layoutMode === 'NONE') return null
  // A grid is filled row by row, so it counts as horizontal.
  const isVertical = layoutMode === 'VERTICAL'
  return isVertical === (axis === 'VERTICAL') ? 'along' : 'across'
}

const TEXT_HUGS: Record<TextAutoResize, readonly LayoutSizingAxis[]> = {
  NONE: [],
  TRUNCATE: [],
  HEIGHT: ['VERTICAL'],
  WIDTH_AND_HEIGHT: ['HORIZONTAL', 'VERTICAL']
}

function hugsContent(node: SceneNode, axis: LayoutSizingAxis): boolean {
  if (node.type === 'TEXT') return TEXT_HUGS[node.textAutoResize].includes(axis)
  const run = runs(axis, node)
  return run !== null && node[HUG_FIELDS[run]] === 'HUG'
}

/** Whether a frame stretches the children that leave their own alignment on auto. */
function stretchesChildren(frame: SceneNode): boolean {
  return frame.counterAxisAlign === 'STRETCH' && frame.layoutMode !== 'GRID'
}

function fillsFrame(node: SceneNode, frame: SceneNode, axis: LayoutSizingAxis): boolean {
  if (runs(axis, frame) === 'along') return node.layoutGrow > 0
  if (node.layoutAlignSelf === 'AUTO') return stretchesChildren(frame)
  return node.layoutAlignSelf === 'STRETCH'
}

function parentOf(graph: SceneGraph, { parentId }: SceneNode): SceneNode | undefined {
  return parentId ? graph.getNode(parentId) : undefined
}

/** The parent if its auto layout places the node, which it must to be filled. */
function placingFrame(parent: SceneNode | undefined, node: SceneNode): SceneNode | null {
  const isPlaced = parent && parent.layoutMode !== 'NONE' && node.layoutPositioning !== 'ABSOLUTE'
  return isPlaced ? parent : null
}

/** The node's sizing on one axis. */
export function layoutSizing(
  graph: SceneGraph,
  node: SceneNode,
  axis: LayoutSizingAxis
): LayoutSizing {
  return layoutSizingInParent(parentOf(graph, node), node, axis)
}

/** The same, where the parent is at hand and the graph is not. */
export function layoutSizingInParent(
  parent: SceneNode | undefined,
  node: SceneNode,
  axis: LayoutSizingAxis
): LayoutSizing {
  const frame = placingFrame(parent, node)
  if (frame && fillsFrame(node, frame, axis)) return 'FILL'
  // A text that no auto layout places counts as fixed in Figma, even as it grows with its content.
  const canHug = frame !== null || node.layoutMode !== 'NONE'
  return canHug && hugsContent(node, axis) ? 'HUG' : 'FIXED'
}

const SIZINGS: readonly LayoutSizing[] = ['FIXED', 'HUG', 'FILL']

/** The sizings a menu can offer for this node, whichever the axis. */
export function layoutSizingOptions(graph: SceneGraph, node: SceneNode): LayoutSizing[] {
  return SIZINGS.filter((sizing) => !layoutSizingError(graph, node, sizing))
}

/** Why this node can't take a sizing, worded as Figma's plugin API does; undefined if it can. */
export function layoutSizingError(
  graph: SceneGraph,
  node: SceneNode,
  value: LayoutSizing
): string | undefined {
  const isFrame = node.layoutMode !== 'NONE'
  const isChild = (parentOf(graph, node)?.layoutMode ?? 'NONE') !== 'NONE'
  if (!isFrame && !isChild) {
    return 'node must be an auto-layout frame or a child of an auto-layout frame'
  }
  switch (value) {
    case 'FILL':
      if (!isChild) return 'FILL can only be set on children of auto-layout frames'
      if (node.layoutPositioning !== 'ABSOLUTE') return undefined
      return 'FILL cannot be set on absolute positioned auto-layout children'
    case 'HUG':
      if (isFrame || node.type === 'TEXT') return undefined
      return 'HUG can only be set on auto-layout frames or text children of auto-layout frames'
    default:
      return undefined
  }
}

/** What makes a node fill its frame on an axis, or stop, if it doesn't already. */
function fillChanges(
  node: SceneNode,
  frame: SceneNode,
  axis: LayoutSizingAxis,
  shouldFill: boolean
): Partial<SceneNode> {
  const fills = fillsFrame(node, frame, axis)
  if (runs(axis, frame) === 'along') {
    return fills === shouldFill ? {} : { layoutGrow: Number(shouldFill) }
  }
  // Filling is written on the node even when the frame stretches it, so it outlasts the frame's.
  if (shouldFill) return node.layoutAlignSelf === 'STRETCH' ? {} : { layoutAlignSelf: 'STRETCH' }
  if (!fills) return {}
  return { layoutAlignSelf: stretchesChildren(frame) ? 'MIN' : 'AUTO' }
}

/** The resizing that hugs a text on one axis or stops to, and leaves its other axis as it is. */
function textResizeChange(
  graph: SceneGraph,
  node: SceneNode,
  axis: LayoutSizingAxis,
  shouldHug: boolean
): Partial<SceneNode> {
  const hugs = (side: LayoutSizingAxis) =>
    side === axis ? shouldHug : layoutSizing(graph, node, side) === 'HUG'
  let resize: TextAutoResize = 'NONE'
  if (hugs('VERTICAL')) resize = hugs('HORIZONTAL') ? 'WIDTH_AND_HEIGHT' : 'HEIGHT'
  const current = node.textAutoResize
  // A truncated text is already fixed, and has to stay truncated.
  const isSame = resize === current || (resize === 'NONE' && current === 'TRUNCATE')
  return isSame ? {} : { textAutoResize: resize }
}

/**
 * What to write for the node to size this way on an axis, without what it holds already. Empty
 * for a sizing that `layoutSizingError` refuses.
 */
export function layoutSizingUpdates(
  graph: SceneGraph,
  node: SceneNode,
  axis: LayoutSizingAxis,
  value: LayoutSizing
): Partial<SceneNode> {
  if (layoutSizingError(graph, node, value)) return {}
  const shouldHug = value === 'HUG'
  const frame = placingFrame(parentOf(graph, node), node)
  const changes = frame ? fillChanges(node, frame, axis, value === 'FILL') : {}
  const run = runs(axis, node)
  if (run && (node[HUG_FIELDS[run]] === 'HUG') !== shouldHug) {
    changes[HUG_FIELDS[run]] = shouldHug ? 'HUG' : 'FIXED'
  }
  if (node.type !== 'TEXT') return changes
  return { ...changes, ...textResizeChange(graph, node, axis, shouldHug) }
}

/**
 * How the parent has to change when a child is set to fill it: a parent that hugs on that axis
 * keeps its present size instead, as Figma does. Otherwise each would wait for the other's size,
 * and the child would collapse.
 */
export function fillingParentUpdates(
  graph: SceneGraph,
  node: SceneNode,
  axis: LayoutSizingAxis
): { id: string; updates: Partial<SceneNode> } | undefined {
  const frame = placingFrame(parentOf(graph, node), node)
  if (!frame || layoutSizing(graph, frame, axis) !== 'HUG') return undefined
  return { id: frame.id, updates: layoutSizingUpdates(graph, frame, axis, 'FIXED') }
}

import type { LayoutMode, SceneGraph, SceneNode } from '@kalka/scene-graph'
import { getAxisAlignedBoundsInParent } from '@kalka/scene-graph/coordinate'
import type { Rect } from '@kalka/scene-graph/primitives'

import {
  inferredCounterAlign,
  inferredSpacing,
  type FlowDirection
} from '#core/editor/layout-inference'

type LayoutChanges = Partial<SceneNode>

/** The space between the columns of a layout, and between its rows. */
interface Gaps {
  columns: number
  rows: number
}

/** The layers a frame's auto layout places: all but those positioned absolutely. */
export const flowLayers = (graph: SceneGraph, frameId: string): SceneNode[] =>
  graph.getChildren(frameId).filter((layer) => layer.layoutPositioning !== 'ABSOLUTE')

export const boxesOf = (graph: SceneGraph, frameId: string, layers: readonly SceneNode[]): Rect[] =>
  layers.map((layer) => getAxisAlignedBoundsInParent([layer], frameId, graph))

/** What a layout's gaps are, whichever fields hold them: a row's spacing is between columns. */
function readGaps(frame: SceneNode): Gaps {
  const { layoutMode, itemSpacing, counterAxisSpacing, gridColumnGap, gridRowGap } = frame
  if (layoutMode === 'GRID') return { columns: gridColumnGap, rows: gridRowGap }
  if (layoutMode === 'HORIZONTAL') return { columns: itemSpacing, rows: counterAxisSpacing }
  if (layoutMode === 'VERTICAL') return { columns: counterAxisSpacing, rows: itemSpacing }
  return { columns: 0, rows: 0 }
}

const padding = (top: number, right: number, bottom: number, left: number) => ({
  paddingTop: top,
  paddingRight: right,
  paddingBottom: bottom,
  paddingLeft: left
})

const sizing = (both: 'HUG' | 'FIXED') => ({ primaryAxisSizing: both, counterAxisSizing: both })

/** Equal shares of the frame, one for each column or row. */
const equalTracks = (count: number): SceneNode['gridTemplateColumns'] =>
  Array.from({ length: count }, () => ({ sizing: 'FR', value: 1 }))

/** About as many columns as rows, two at least, with the gaps the frame's flow had. */
function gridChanges(frame: SceneNode, layerCount: number): LayoutChanges {
  const columns = Math.max(2, Math.ceil(Math.sqrt(layerCount)))
  const gaps = readGaps(frame)
  const isNew = frame.layoutMode === 'NONE'
  // A frame that hugged its layers keeps hugging the grid, so gaps and new rows grow it.
  const hugs =
    !isNew && [frame.primaryAxisSizing, frame.counterAxisSizing].some((size) => size === 'HUG')
  return {
    gridTemplateColumns: equalTracks(columns),
    gridTemplateRows: equalTracks(Math.max(1, Math.ceil(layerCount / columns))),
    gridColumnGap: gaps.columns,
    gridRowGap: gaps.rows,
    ...sizing(hugs ? 'HUG' : 'FIXED'),
    ...(isNew && padding(0, 0, 0, 0))
  }
}

/** The space between the layers and each side of their frame, for a flow that hugs them. */
function paddingAround(frame: SceneNode, boxes: readonly Rect[], flow: FlowDirection, gap: number) {
  const left = Math.min(...boxes.map((box) => box.x))
  const top = Math.min(...boxes.map((box) => box.y))
  const right = Math.max(...boxes.map((box) => box.x + box.width))
  const bottom = Math.max(...boxes.map((box) => box.y + box.height))
  const inset = (space: number) => Math.max(0, Math.round(space))
  const sides = padding(
    inset(top),
    inset(frame.width - right),
    inset(frame.height - bottom),
    inset(left)
  )
  // Layers piled on each other spread out along the flow, past where the pile ended: the space
  // left after the pile is not a padding to keep, so the end mirrors the start instead.
  const row = flow === 'HORIZONTAL'
  const length = boxes.reduce((sum, box) => sum + gap + (row ? box.width : box.height), -gap)
  const spreadsOut = length > (row ? right - left : bottom - top) + 1
  if (spreadsOut && row) sides.paddingRight = sides.paddingLeft
  if (spreadsOut && !row) sides.paddingBottom = sides.paddingTop
  return sides
}

/**
 * Figma keeps a frame's look when it gains auto layout: an empty frame keeps its size, and a frame
 * with layers hugs them with the padding and spacing they already have, so it stays in place.
 */
function flowChanges(frame: SceneNode, boxes: readonly Rect[], flow: FlowDirection): LayoutChanges {
  const itemSpacing = inferredSpacing(boxes, flow)
  const isEmpty = boxes.length === 0
  return {
    itemSpacing,
    primaryAxisAlign: 'MIN',
    counterAxisAlign: inferredCounterAlign(boxes, flow),
    ...sizing(isEmpty ? 'FIXED' : 'HUG'),
    ...(isEmpty ? padding(0, 0, 0, 0) : paddingAround(frame, boxes, flow, itemSpacing))
  }
}

/** What a frame's layout fields become when it goes from the layout it has to `mode`. */
export function layoutModeChanges(
  graph: SceneGraph,
  frame: SceneNode,
  mode: LayoutMode
): LayoutChanges {
  const previous = frame.layoutMode
  const changes: LayoutChanges = { layoutMode: mode }
  if (mode === 'NONE' || mode === previous) return changes
  if (mode === 'GRID') return { ...changes, ...gridChanges(frame, frame.childIds.length) }
  if (previous === 'NONE') {
    const boxes = boxesOf(graph, frame.id, flowLayers(graph, frame.id))
    return { ...changes, ...flowChanges(frame, boxes, mode) }
  }
  if (previous !== 'GRID') return changes
  // As in Figma, a grid's gaps stay: the one along the new flow, and the one across it.
  const { columns, rows } = readGaps(frame)
  return mode === 'HORIZONTAL'
    ? { ...changes, itemSpacing: columns, counterAxisSpacing: rows }
    : { ...changes, itemSpacing: rows, counterAxisSpacing: columns }
}

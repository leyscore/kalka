import type { Editor } from '@kalka/core/editor'
import { drawnLayers, type SceneNode } from '@kalka/scene-graph'
import { getAbsolutePosition } from '@kalka/scene-graph/coordinate'
import type { Rect } from '@kalka/scene-graph/primitives'
import { resolveNodeLayoutDirection } from '@kalka/scene-graph/text-direction'

import type { DragMove } from '#vue/shared/input/types'

/** A child's place on the canvas, along the frame's flow and across it. */
interface FlowBox {
  start: number
  end: number
  crossStart: number
  crossEnd: number
}

/** The children on one line of the flow; a frame that does not wrap has a single one. */
interface FlowLine {
  /** Where the line's first child is among the children in the flow. */
  offset: number
  boxes: FlowBox[]
  crossStart: number
  crossEnd: number
}

function canvasBox(node: SceneNode, editor: Editor): Rect {
  const { x, y } = getAbsolutePosition(node, drawnLayers(editor.graph))
  return { x, y, width: node.width, height: node.height }
}

function flowBox({ x, y, width, height }: Rect, isRow: boolean): FlowBox {
  return isRow
    ? { start: x, end: x + width, crossStart: y, crossEnd: y + height }
    : { start: y, end: y + height, crossStart: x, crossEnd: x + width }
}

function layoutDirection(frame: SceneNode, editor: Editor): 'LTR' | 'RTL' {
  const parent = frame.parentId ? editor.graph.getNode(frame.parentId) : undefined
  return resolveNodeLayoutDirection(frame, parent ? layoutDirection(parent, editor) : 'LTR')
}

/** Breaks the flow where a child of a wrapping frame starts past the line before it. */
function flowLines(boxes: readonly FlowBox[], wraps: boolean): FlowLine[] {
  const lines: FlowLine[] = []
  for (const [offset, box] of boxes.entries()) {
    const line = lines.at(-1)
    if (!line || (wraps && box.crossStart >= line.crossEnd)) {
      const { crossStart, crossEnd } = box
      lines.push({ offset, boxes: [box], crossStart, crossEnd })
      continue
    }
    line.boxes.push(box)
    line.crossStart = Math.min(line.crossStart, box.crossStart)
    line.crossEnd = Math.max(line.crossEnd, box.crossEnd)
  }
  return lines
}

/** The line a point across the flow is on, or nearest to. */
function lineAt(lines: readonly FlowLine[], cross: number): FlowLine | undefined {
  return (
    lines.find((line, index) => {
      const next = lines.at(index + 1)
      return next && cross < (line.crossEnd + next.crossStart) / 2
    }) ?? lines.at(-1)
  )
}

/**
 * The index among all of the frame's children that puts a layer at `flowIndex` of the flow. The
 * layers being moved do not count, and absolute-positioned ones only take up an index.
 */
function childIndex(
  children: readonly SceneNode[],
  flowIndex: number,
  movingIds: ReadonlySet<string>
): number {
  let index = 0
  let inFlow = 0
  for (const child of children) {
    if (movingIds.has(child.id)) continue
    if (child.layoutPositioning !== 'ABSOLUTE') {
      if (inFlow === flowIndex) break
      inFlow++
    }
    index++
  }
  return index
}

interface Insertion {
  isRow: boolean
  /** Whether the flow runs right to left. */
  reversed: boolean
  line: FlowLine | undefined
  /** The place in the line, and the index among all of the frame's children. */
  lineIndex: number
  index: number
}

function insertionAt(
  frame: SceneNode,
  cx: number,
  cy: number,
  editor: Editor,
  movingIds: ReadonlySet<string>
): Insertion {
  const isRow = frame.layoutMode === 'HORIZONTAL'
  const reversed = isRow && layoutDirection(frame, editor) === 'RTL'
  const [along, across] = isRow ? [cx, cy] : [cy, cx]
  const children = editor.graph.getChildren(frame.id)
  const boxes = children
    .filter((child) => child.layoutPositioning !== 'ABSOLUTE' && !movingIds.has(child.id))
    .map((child) => flowBox(canvasBox(child, editor), isRow))
  const line = lineAt(flowLines(boxes, frame.layoutWrap === 'WRAP'), across)
  // It goes before the first child whose middle is still ahead of the pointer.
  const next = line?.boxes.findIndex(({ start, end }) => {
    const middle = (start + end) / 2
    return reversed ? along > middle : along < middle
  })
  const lineIndex = next === undefined || next < 0 ? (line?.boxes.length ?? 0) : next
  const index = childIndex(children, (line?.offset ?? 0) + lineIndex, movingIds)
  return { isRow, reversed, line, lineIndex, index }
}

/** Turns a canvas point into an index in the frame's child order. */
export function autoLayoutInsertIndex(
  frame: SceneNode,
  cx: number,
  cy: number,
  editor: Editor,
  movingIds: ReadonlySet<string>
): number {
  return insertionAt(frame, cx, cy, editor, movingIds).index
}

/** Where the indicator crosses the flow: between two children, or half a gap past the last. */
function indicatorPosition(
  { reversed, line, lineIndex }: Insertion,
  frame: SceneNode,
  content: FlowBox
): number {
  const before = line?.boxes.at(lineIndex - 1)
  const after = line?.boxes.at(lineIndex)
  const halfGap = (reversed ? -1 : 1) * (frame.itemSpacing / 2)
  // Right to left, a child's leading edge is its right one.
  const leading = (box: FlowBox) => (reversed ? box.end : box.start)
  const trailing = (box: FlowBox) => (reversed ? box.start : box.end)
  if (lineIndex > 0 && before)
    return after ? (trailing(before) + leading(after)) / 2 : trailing(before) + halfGap
  return after ? leading(after) - halfGap : leading(content)
}

/** The frame's box inside its padding. */
function contentBox(frame: SceneNode, isRow: boolean, editor: Editor): FlowBox {
  const { x, y, width, height } = canvasBox(frame, editor)
  const { paddingLeft, paddingTop, paddingRight, paddingBottom } = frame
  return flowBox(
    {
      x: x + paddingLeft,
      y: y + paddingTop,
      width: width - paddingLeft - paddingRight,
      height: height - paddingTop - paddingBottom
    },
    isRow
  )
}

/** Whether the only layer that moves would land where it already is. */
function staysInPlace(
  frame: SceneNode,
  index: number,
  editor: Editor,
  movingIds: ReadonlySet<string>
): boolean {
  if (movingIds.size !== 1) return false
  const [id] = movingIds
  return editor.graph.getNode(id)?.parentId === frame.id && frame.childIds.indexOf(id) === index
}

/** Draws the line where a drop at the cursor puts the moved layers in an auto layout frame. */
export function computeAutoLayoutIndicatorForFrame(
  frame: SceneNode,
  cx: number,
  cy: number,
  editor: Editor,
  movingIds: ReadonlySet<string> = editor.state.selectedIds
) {
  const insertion = insertionAt(frame, cx, cy, editor, movingIds)
  const { isRow, line, index } = insertion
  if (staysInPlace(frame, index, editor, movingIds)) {
    editor.setLayoutInsertIndicator(null)
    return
  }
  const content = contentBox(frame, isRow, editor)
  const position = indicatorPosition(insertion, frame, content)
  // It spans the whole frame, or only the wrapped line it is on.
  const { crossStart, crossEnd } = frame.layoutWrap === 'WRAP' && line ? line : content
  editor.setLayoutInsertIndicator({
    parentId: frame.id,
    index,
    x: isRow ? position : crossStart,
    y: isRow ? crossStart : position,
    length: crossEnd - crossStart,
    direction: isRow ? 'VERTICAL' : 'HORIZONTAL'
  })
}

/** The same line for a layer reordered inside the frame it is already in. */
export function computeAutoLayoutIndicator(d: DragMove, cx: number, cy: number, editor: Editor) {
  const frame = d.flowId ? editor.graph.getNode(d.flowId) : undefined
  if (!frame || frame.layoutMode === 'NONE') return
  computeAutoLayoutIndicatorForFrame(frame, cx, cy, editor, new Set(d.originals.keys()))
}

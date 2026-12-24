import type { Editor } from '@kalka/core/editor'
import { drawnLayers, type SceneNode, type Vector } from '@kalka/scene-graph'
import { getAbsolutePosition } from '@kalka/scene-graph/coordinate'

/** How far the pointer still finds a spacing: from its line, inside a padding, and from a gap. */
const REACH = { tick: 8, padding: 20, gap: 12 }

type AutoLayoutHover = NonNullable<Editor['state']['autoLayoutHover']>
type PaddingSide = NonNullable<AutoLayoutHover['side']>

/** The children a frame lays out, which its gaps run between. */
function flowChildren(frame: SceneNode, editor: Editor): SceneNode[] {
  const children: SceneNode[] = []
  for (const id of frame.childIds) {
    const child = editor.graph.getNode(id)
    if (child?.visible && child.layoutPositioning !== 'ABSOLUTE') children.push(child)
  }
  return children
}

/** Whether a point is on the tick drawn in the middle of a padding or a gap. */
function isOnTick(point: Vector, tick: Vector): boolean {
  const reach = REACH.tick
  return Math.abs(point.x - tick.x) <= reach && Math.abs(point.y - tick.y) <= reach
}

/** The padding under a point in the frame's axes: its tick, or the band along its side. */
function hoveredPadding(frame: SceneNode, point: Vector): AutoLayoutHover | null {
  const { width, height } = frame
  const sides: [side: PaddingSide, padding: number, depth: number, tick: Vector][] = [
    ['top', frame.paddingTop, point.y, { x: width / 2, y: frame.paddingTop / 2 }],
    [
      'bottom',
      frame.paddingBottom,
      height - point.y,
      { x: width / 2, y: height - frame.paddingBottom / 2 }
    ],
    ['left', frame.paddingLeft, point.x, { x: frame.paddingLeft / 2, y: height / 2 }],
    [
      'right',
      frame.paddingRight,
      width - point.x,
      { x: width - frame.paddingRight / 2, y: height / 2 }
    ]
  ]
  for (const [side, padding, depth, tick] of sides) {
    if (padding <= 0) continue
    if (isOnTick(point, tick)) return { nodeId: frame.id, kind: 'padding-value', side }
    if (depth <= Math.min(padding, REACH.padding))
      return { nodeId: frame.id, kind: 'padding', side }
  }
  return null
}

/** The gap under a point in the frame's axes: its tick, or the band between two children. */
function hoveredGap(
  frame: SceneNode,
  children: readonly SceneNode[],
  point: Vector
): AutoLayoutHover | null {
  if (frame.itemSpacing <= 0) return null
  const isRow = frame.layoutMode === 'HORIZONTAL'
  const top = isRow ? frame.paddingTop : frame.paddingLeft
  const bottom = isRow ? frame.height - frame.paddingBottom : frame.width - frame.paddingRight
  const across = isRow ? point.y : point.x
  if (across < top || across > bottom) return null
  const along = isRow ? point.x : point.y
  const middle = (top + bottom) / 2

  for (const [index, next] of children.entries()) {
    const previous = index > 0 ? children[index - 1] : undefined
    if (!previous) continue
    const from = isRow ? previous.x + previous.width : previous.y + previous.height
    const to = isRow ? next.x : next.y
    if (to < from) continue
    const tick = (from + to) / 2
    if (isOnTick(point, isRow ? { x: tick, y: middle } : { x: middle, y: tick }))
      return { nodeId: frame.id, kind: 'spacing-value', index: index - 1 }
    const reach = REACH.gap
    if (along >= from - reach && along <= to + reach)
      return { nodeId: frame.id, kind: 'spacing', index: index - 1 }
  }
  return null
}

function childIndexAt(children: readonly SceneNode[], { x, y }: Vector): number {
  return children.findIndex(
    (child) =>
      x >= child.x && y >= child.y && x <= child.x + child.width && y <= child.y + child.height
  )
}

/** What of the one selected auto layout frame is under a point: a gap, a padding or a child. */
export function resolveAutoLayoutHover(
  cx: number,
  cy: number,
  editor: Editor
): AutoLayoutHover | null {
  const [selectedId, other] = editor.state.selectedIds
  const frame = selectedId && !other ? editor.graph.getNode(selectedId) : undefined
  if (frame?.layoutMode !== 'HORIZONTAL' && frame?.layoutMode !== 'VERTICAL') return null

  const origin = getAbsolutePosition(frame, drawnLayers(editor.graph))
  const point = { x: cx - origin.x, y: cy - origin.y }
  if (point.x < 0 || point.y < 0 || point.x > frame.width || point.y > frame.height) return null

  const children = flowChildren(frame, editor)
  const value = hoveredGap(frame, children, point) ?? hoveredPadding(frame, point)
  if (value) return value
  const index = childIndexAt(children, point)
  return index < 0
    ? { nodeId: frame.id, kind: 'frame' }
    : { nodeId: frame.id, kind: 'children', index }
}

/**
 * Whether a canvas point lies on one of the frame's laid-out children. The gap's hover band
 * reaches over its neighbours, which a press there should still move rather than resize.
 */
export function isOnLayoutChild(cx: number, cy: number, frame: SceneNode, editor: Editor): boolean {
  const origin = getAbsolutePosition(frame, drawnLayers(editor.graph))
  const point = { x: cx - origin.x, y: cy - origin.y }
  return childIndexAt(flowChildren(frame, editor), point) >= 0
}

/** An auto layout frame's value the canvas edits in place: a padding or the gap. */
export type AutoLayoutValueField =
  | 'paddingTop'
  | 'paddingRight'
  | 'paddingBottom'
  | 'paddingLeft'
  | 'itemSpacing'

const PADDING_FIELDS = {
  top: 'paddingTop',
  right: 'paddingRight',
  bottom: 'paddingBottom',
  left: 'paddingLeft'
} as const satisfies Record<PaddingSide, AutoLayoutValueField>

/** The value a hover over a padding or a gap edits, as Figma opens it on a double-click. */
export function autoLayoutValueField(hover: AutoLayoutHover): AutoLayoutValueField | null {
  if ((hover.kind === 'padding' || hover.kind === 'padding-value') && hover.side)
    return PADDING_FIELDS[hover.side]
  if (hover.kind === 'spacing' || hover.kind === 'spacing-value') return 'itemSpacing'
  return null
}

/**
 * Where the editor for a value sits, in canvas coordinates: the middle of the padding, or of
 * the gap a double-click opened, as the hover draws its tick.
 */
export function autoLayoutValueAnchor(
  editor: Editor,
  nodeId: string,
  field: AutoLayoutValueField,
  gap = 0
): Vector | null {
  const node = editor.graph.getNode(nodeId)
  if (!node) return null
  const abs = getAbsolutePosition(node, drawnLayers(editor.graph))
  const middle = { x: abs.x + node.width / 2, y: abs.y + node.height / 2 }
  if (field === 'paddingTop') return { x: middle.x, y: abs.y + node.paddingTop / 2 }
  if (field === 'paddingBottom')
    return { x: middle.x, y: abs.y + node.height - node.paddingBottom / 2 }
  if (field === 'paddingLeft') return { x: abs.x + node.paddingLeft / 2, y: middle.y }
  if (field === 'paddingRight')
    return { x: abs.x + node.width - node.paddingRight / 2, y: middle.y }
  const children = flowChildren(node, editor)
  const prev = children.at(gap)
  const next = children.at(gap + 1)
  if (!prev || !next) return middle
  // Across the flow, the middle of the content box, where the hover draws the gap's tick.
  if (node.layoutMode === 'HORIZONTAL') {
    const y = abs.y + (node.paddingTop + node.height - node.paddingBottom) / 2
    return { x: abs.x + (prev.x + prev.width + next.x) / 2, y }
  }
  const x = abs.x + (node.paddingLeft + node.width - node.paddingRight) / 2
  return { x, y: abs.y + (prev.y + prev.height + next.y) / 2 }
}

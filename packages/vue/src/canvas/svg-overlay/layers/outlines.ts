import type { LabelCache } from '@kalka/core/canvas'
import {
  CODE_FOCUS_FILL_ALPHA,
  COMPONENT_COLOR,
  COMPONENT_SET_BORDER_WIDTH,
  COMPONENT_SET_DASH,
  COMPONENT_SET_DASH_GAP,
  COMPONENT_SET_OUTLINE_RADIUS,
  LAYOUT_OUTLINE_DASH,
  LAYOUT_OUTLINE_GAP,
  SELECTION_COLOR,
  SLOT_COLOR,
  SLOT_EMPTY_FILL_ALPHA
} from '@kalka/core/constants'
import {
  instanceSlotFrames,
  slotPropertyId,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { nodeBox, nodesOf, onNodes } from '#vue/canvas/svg-overlay/draw'
import {
  isComponentLike,
  nodeShape,
  outlineColor,
  type OverlayContext
} from '#vue/canvas/svg-overlay/layers/selection'
import { css, type OverlayShape, type Paint } from '#vue/canvas/svg-overlay/shapes'

type NodeId = string | null | undefined

/** The dashed editing border of each component set without a stroke of its own. */
export function componentSetBordersLayer(
  context: OverlayContext,
  labels: Pick<LabelCache, 'getAllComponentSets'>
): OverlayShape[] {
  const ids = labels.getAllComponentSets().map(({ nodeId }) => nodeId)
  const bare = nodesOf(context.graph, ids).filter(
    ({ strokes }) => !strokes.some(({ visible }) => visible)
  )
  // The corner radius is in the set's own units, so it scales with zoom.
  const border = {
    rx: COMPONENT_SET_OUTLINE_RADIUS,
    stroke: css(COMPONENT_COLOR),
    strokeWidth: COMPONENT_SET_BORDER_WIDTH,
    dash: [COMPONENT_SET_DASH, COMPONENT_SET_DASH_GAP]
  } as const
  return onNodes(context, bare, (set) => [nodeBox(set, border)])
}

/** The layer the code panel points at: tinted and outlined, purple for components. */
export function codeFocusLayer(context: OverlayContext): OverlayShape[] {
  const { graph, overlays } = context
  return onNodes(context, nodesOf(graph, [overlays.codeFocusNodeId]), (node) => {
    const color = isComponentLike(node) ? COMPONENT_COLOR : SELECTION_COLOR
    const fill = css(color, CODE_FOCUS_FILL_ALPHA)
    return [nodeShape(node, { fill, stroke: css(color), strokeWidth: 1 })]
  })
}

const holdsSlots = ({ type }: SceneNode) => type === 'INSTANCE' || type === 'COMPONENT'

/** The slot a layer sits in, if it is reached before the component around it. */
function slotAround(graph: SceneGraph, { parentId }: SceneNode): SceneNode | undefined {
  if (!parentId) return undefined
  const nearest = graph.closest(parentId, (node) => !!slotPropertyId(node) || holdsSlots(node))
  return nearest && slotPropertyId(nearest) ? nearest : undefined
}

/**
 * Dashed pink outlines around the slots of the hovered and selected layers, so content can be
 * placed without hunting, as in Figma: every slot of a component or instance, and the slot a layer
 * sits in. Empty slots are tinted.
 */
export function slotOutlinesLayer(context: OverlayContext, hoveredNodeId: NodeId): OverlayShape[] {
  const { graph, selectedIds } = context
  const focused = new Set(selectedIds)
  if (hoveredNodeId) focused.add(hoveredNodeId)
  // The layers in focus have an outline of their own.
  const slots = new Map<string, SceneNode>()
  for (const node of nodesOf(graph, focused)) {
    const around = slotAround(graph, node)
    const inside = holdsSlots(node) ? instanceSlotFrames(graph, node) : []
    for (const slot of around ? [...inside, around] : inside)
      if (!focused.has(slot.id)) slots.set(slot.id, slot)
  }
  const outline: Paint = { stroke: css(SLOT_COLOR), strokeWidth: 1, dash: [4, 4] }
  const tint: Paint = { fill: css(SLOT_COLOR, SLOT_EMPTY_FILL_ALPHA) }
  return onNodes(context, slots.values(), (slot) => {
    const paints = slot.childIds.length === 0 ? [tint, outline] : [outline]
    return paints.map((paint) => nodeBox(slot, paint))
  })
}

/** Whether auto layout sets the layer's children one after another. */
export function isFlow({ layoutMode }: SceneNode): boolean {
  return layoutMode === 'HORIZONTAL' || layoutMode === 'VERTICAL'
}

/** Layers outlined with dots in the color of the frame that arranges them. */
function dotted(context: OverlayContext, frame: SceneNode, nodes: SceneNode[]): OverlayShape[] {
  const paint: Paint = {
    stroke: css(outlineColor(frame, context.graph)),
    strokeWidth: 1,
    dash: [LAYOUT_OUTLINE_DASH, LAYOUT_OUTLINE_GAP]
  }
  return onNodes(context, nodes, (node) => [nodeBox(node, paint)])
}

/** Dotted outlines around what an auto layout frame arranges, in the frame's outline color. */
export function childOutlines(context: OverlayContext, frame: SceneNode): OverlayShape[] {
  const shown = nodesOf(context.graph, frame.childIds).filter(({ visible }) => visible)
  return dotted(context, frame, shown)
}

/**
 * How auto layout frames arrange layers, as in Figma: dots around the visible children of the
 * hovered one, and around the one that holds a single selected layer. Grid and plain frames show
 * none, and none show while layers transform.
 */
export function layoutOutlinesLayer(
  context: OverlayContext,
  hoveredNodeId: NodeId
): OverlayShape[] {
  const { graph, selectedIds, overlays } = context
  if (overlays.transforming || overlays.marquee || selectedIds.size > 1) return []
  const parents = nodesOf(graph, selectedIds).map(({ parentId }) => parentId)
  const holders = nodesOf(graph, parents).filter(
    (frame) => isFlow(frame) && frame.id !== hoveredNodeId
  )
  const hovered = nodesOf(graph, [hoveredNodeId]).filter(
    (frame) => isFlow(frame) && !selectedIds.has(frame.id)
  )
  return [
    ...holders.flatMap((frame) => dotted(context, frame, [frame])),
    ...hovered.flatMap((frame) => childOutlines(context, frame))
  ]
}
